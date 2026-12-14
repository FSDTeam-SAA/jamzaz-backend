import bcrypt from 'bcryptjs';

import {
  BCRYPT_ROUNDS,
  OTP_MAX_ATTEMPTS,
  OTP_RESEND_COOLDOWN_MS,
  OTP_TTL_MS,
  REFRESH_REUSE_GRACE_MS,
  RESET_TOKEN_TTL_MS,
} from '../../config/constants.js';
import { env } from '../../config/env.js';
import { logActivity } from '../../models/ActivityLog.js';
import { startTrialIfNew } from '../billing/access.service.js';
import { Otp } from '../../models/Otp.js';
import { RefreshToken } from '../../models/RefreshToken.js';
import { User } from '../../models/User.js';
import { ApiError } from '../../utils/ApiError.js';
import { generateOtp, hashOtp, hashToken, randomToken, safeEqual } from '../../utils/crypto.js';
import { signAccessToken } from '../../utils/jwt.js';
import { sendOtpEmail } from '../../utils/mailer.js';

// Compared against when the email does not exist, so a login for an unknown
// email takes as long as one with a wrong password (no account enumeration by timing).
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser-not-a-real-password', BCRYPT_ROUNDS);

export function hashPassword(password) {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

// ---------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------

/** Issues an access token + a new refresh token stored (hashed) in the database. */
export async function createSession(user, meta = {}) {
  const refreshToken = randomToken();
  await RefreshToken.create({
    user: user._id,
    tokenHash: hashToken(refreshToken),
    userAgent: meta.userAgent?.slice(0, 300),
    ip: meta.ip,
    expiresAt: new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000),
  });
  return { accessToken: signAccessToken(user), refreshToken };
}

export async function revokeAllSessions(userId) {
  // Also ends tokens still inside the rotation grace period, so none of them can be replayed.
  await RefreshToken.updateMany(
    { user: userId, $or: [{ revokedAt: null }, { revokedReason: 'rotated' }] },
    { revokedAt: new Date(), revokedReason: 'ended' },
  );
}

const sessionExpired = () =>
  ApiError.unauthorized('Your session has expired. Please log in again.', { code: 'SESSION_EXPIRED' });

/** Refresh-token rotation: each refresh token can be exchanged exactly once. */
export async function refreshSession(rawToken, meta) {
  if (!rawToken) throw sessionExpired();

  const record = await RefreshToken.findOne({ tokenHash: hashToken(rawToken) });
  if (!record || record.expiresAt <= new Date()) throw sessionExpired();

  if (record.revokedAt) {
    const sinceRevoked = Date.now() - record.revokedAt.getTime();
    // Only a token that was just rotated gets the grace period. A token ended by
    // logout or by reuse detection never works again.
    if (record.revokedReason !== 'rotated' || sinceRevoked > REFRESH_REUSE_GRACE_MS) {
      // An old token came back: it was probably stolen. End every session of this user.
      await revokeAllSessions(record.user);
      throw sessionExpired();
    }
  } else {
    // If a parallel refresh claims it first, that is fine: we are inside the grace period.
    await RefreshToken.updateOne(
      { _id: record._id, revokedAt: null },
      { revokedAt: new Date(), revokedReason: 'rotated' },
    );
  }

  const user = await User.findById(record.user);
  if (!user || user.status === 'suspended') {
    await revokeAllSessions(record.user);
    throw sessionExpired();
  }

  return { user, tokens: await createSession(user, meta) };
}

export async function endSession(rawToken) {
  if (!rawToken) return;
  await RefreshToken.updateOne(
    { tokenHash: hashToken(rawToken), $or: [{ revokedAt: null }, { revokedReason: 'rotated' }] },
    { revokedAt: new Date(), revokedReason: 'ended' },
  );
}

// ---------------------------------------------------------------------------
// One-time codes
// ---------------------------------------------------------------------------

/**
 * Creates and emails a new code, replacing any previous one for this email + purpose.
 * Returns false (without sending) when a code was sent less than a minute ago.
 */
async function issueOtp(email, purpose) {
  const previous = await Otp.findOne({ email, purpose }).sort({ createdAt: -1 });
  if (previous && Date.now() - previous.createdAt.getTime() < OTP_RESEND_COOLDOWN_MS) {
    return false;
  }

  const code = generateOtp();
  await Otp.deleteMany({ email, purpose });
  await Otp.create({ email, purpose, codeHash: hashOtp(code), expiresAt: new Date(Date.now() + OTP_TTL_MS) });
  await sendOtpEmail(email, code, purpose);
  return true;
}

/** Checks a code, counting the attempt. Throws on a wrong, expired or exhausted code. */
async function consumeOtp(email, purpose, code) {
  const record = await Otp.findOneAndUpdate(
    { email, purpose, verifiedAt: null, attempts: { $lt: OTP_MAX_ATTEMPTS }, expiresAt: { $gt: new Date() } },
    { $inc: { attempts: 1 } },
    { returnDocument: 'after' },
  );

  if (!record) {
    throw ApiError.badRequest('This code is invalid or has expired. Please request a new one.', {
      code: 'OTP_EXPIRED',
    });
  }

  if (!safeEqual(hashOtp(code), record.codeHash)) {
    const remaining = OTP_MAX_ATTEMPTS - record.attempts;
    if (remaining <= 0) {
      throw ApiError.badRequest('Too many incorrect attempts. Please request a new code.', {
        code: 'OTP_EXPIRED',
      });
    }
    throw ApiError.badRequest(
      `Incorrect code. ${remaining} attempt${remaining === 1 ? '' : 's'} left.`,
      { code: 'OTP_INCORRECT', errors: { otp: 'Incorrect code' } },
    );
  }

  return record;
}

// ---------------------------------------------------------------------------
// Flows
// ---------------------------------------------------------------------------

export async function signup({ firstName, lastName, email, password }) {
  const existing = await User.findOne({ email });

  if (existing?.emailVerified) {
    throw ApiError.conflict('An account with this email already exists. Please log in.', {
      code: 'EMAIL_TAKEN',
      errors: { email: 'An account with this email already exists' },
    });
  }

  const passwordHash = await hashPassword(password);
  let user;

  if (existing) {
    // Unverified account: nobody has proven they own this email yet, so the
    // newest signup wins (stops someone "reserving" another person's email).
    existing.set({ firstName, lastName, passwordHash });
    user = await existing.save();
  } else {
    user = await User.create({ firstName, lastName, email, passwordHash });
    await logActivity({ user: user._id, action: 'signup' });
  }

  await issueOtp(email, 'verify');
  return { email: user.email };
}

export async function login({ email, password }, meta) {
  const user = await User.findOne({ email }).select('+passwordHash');
  const passwordOk = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);

  if (!user || !passwordOk) {
    throw ApiError.unauthorized('Invalid email or password', { code: 'INVALID_CREDENTIALS' });
  }
  if (user.status === 'suspended') {
    throw ApiError.forbidden('Your account has been suspended. Please contact support.', {
      code: 'ACCOUNT_SUSPENDED',
    });
  }
  if (!user.emailVerified) {
    await issueOtp(email, 'verify');
    throw ApiError.forbidden('Please verify your email. We have sent you a code.', {
      code: 'EMAIL_NOT_VERIFIED',
    });
  }

  user.lastLoginAt = new Date();
  await user.save();
  await logActivity({ user: user._id, action: 'login' });

  return { user, tokens: await createSession(user, meta) };
}

/** Always succeeds from the caller's point of view, so it cannot reveal which emails exist. */
export async function forgotPassword({ email }) {
  const user = await User.findOne({ email });
  if (user && user.status === 'active') {
    await issueOtp(email, 'reset');
  }
}

export async function resendOtp({ email, purpose }) {
  const user = await User.findOne({ email });
  if (!user) return;
  if (purpose === 'verify' && user.emailVerified) return;
  if (purpose === 'reset' && user.status !== 'active') return;

  const sent = await issueOtp(email, purpose);
  if (!sent) {
    throw ApiError.tooMany('Please wait a minute before requesting another code.', { code: 'OTP_COOLDOWN' });
  }
}

/**
 * purpose "verify": marks the email verified and logs the user in → { user, tokens }
 * purpose "reset":  exchanges the code for a short-lived reset token → { resetToken }
 */
export async function verifyOtp({ email, otp, purpose }, meta) {
  const record = await consumeOtp(email, purpose, otp);

  if (purpose === 'verify') {
    const user = await User.findOne({ email });
    if (!user) throw ApiError.badRequest('This code is invalid or has expired.', { code: 'OTP_EXPIRED' });
    if (user.status === 'suspended') {
      throw ApiError.forbidden('Your account has been suspended. Please contact support.', {
        code: 'ACCOUNT_SUSPENDED',
      });
    }

    user.emailVerified = true;
    user.lastLoginAt = new Date();
    await user.save();
    await Otp.deleteOne({ _id: record._id });
    await logActivity({ user: user._id, action: 'email_verified' });
    // First verification starts the 3-day free trial (never a second one).
    await startTrialIfNew(user);

    return { user, tokens: await createSession(user, meta) };
  }

  const resetToken = randomToken(32);
  record.set({
    verifiedAt: new Date(),
    resetTokenHash: hashToken(resetToken),
    expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS),
  });
  await record.save();

  return { resetToken };
}

export async function resetPassword({ email, token, newPassword }) {
  const record = await Otp.findOne({
    email,
    purpose: 'reset',
    resetTokenHash: hashToken(token),
    expiresAt: { $gt: new Date() },
  });
  const user = record && (await User.findOne({ email }));

  if (!record || !user) {
    throw ApiError.badRequest('Your reset session has expired. Please start again.', {
      code: 'RESET_TOKEN_INVALID',
    });
  }

  user.passwordHash = await hashPassword(newPassword);
  // They just proved they own the inbox.
  user.emailVerified = true;
  await user.save();

  await Otp.deleteOne({ _id: record._id });
  await revokeAllSessions(user._id);
  await logActivity({ user: user._id, action: 'password_reset' });
}
