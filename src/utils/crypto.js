import crypto from 'node:crypto';

import { env } from '../config/env.js';

/** Opaque random token (refresh tokens, password-reset tokens). */
export function randomToken(bytes = 48) {
  return crypto.randomBytes(bytes).toString('base64url');
}

/** Tokens are stored hashed so a database leak does not leak live sessions. */
export function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/** 6-digit numeric one-time code. */
export function generateOtp() {
  return crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
}

export function hashOtp(code) {
  return crypto.createHmac('sha256', env.OTP_SECRET).update(code).digest('hex');
}

export function safeEqual(a, b) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}
