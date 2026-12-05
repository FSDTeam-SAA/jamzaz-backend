import { toPublicUser } from '../../models/User.js';
import { clearAuthCookies, REFRESH_COOKIE, setAuthCookies } from '../../utils/authCookies.js';
import { sendSuccess } from '../../utils/response.js';
import * as authService from './auth.service.js';

const requestMeta = (req) => ({ userAgent: req.get('user-agent'), ip: req.ip });

export async function signup(req, res) {
  const data = await authService.signup(req.body);
  sendSuccess(res, {
    status: 201,
    message: 'Account created. We sent a verification code to your email.',
    data,
  });
}

export async function login(req, res) {
  const { user, tokens } = await authService.login(req.body, requestMeta(req));
  setAuthCookies(res, tokens);
  sendSuccess(res, { message: 'Logged in successfully', data: toPublicUser(user) });
}

export async function refresh(req, res) {
  try {
    const { user, tokens } = await authService.refreshSession(req.cookies?.[REFRESH_COOKIE], requestMeta(req));
    setAuthCookies(res, tokens);
    sendSuccess(res, { message: 'Session refreshed', data: toPublicUser(user) });
  } catch (error) {
    clearAuthCookies(res);
    throw error;
  }
}

export async function logout(req, res) {
  await authService.endSession(req.cookies?.[REFRESH_COOKIE]);
  clearAuthCookies(res);
  sendSuccess(res, { message: 'Logged out successfully' });
}

export async function me(req, res) {
  sendSuccess(res, { data: toPublicUser(req.user) });
}

export async function forgotPassword(req, res) {
  await authService.forgotPassword(req.body);
  sendSuccess(res, { message: 'If an account exists for this email, we sent a reset code.' });
}

export async function resendOtp(req, res) {
  await authService.resendOtp(req.body);
  sendSuccess(res, { message: 'If an account exists for this email, we sent a new code.' });
}

export async function verifyOtp(req, res) {
  const result = await authService.verifyOtp(req.body, requestMeta(req));

  if (result.tokens) {
    setAuthCookies(res, result.tokens);
    return sendSuccess(res, { message: 'Email verified', data: { user: toPublicUser(result.user) } });
  }
  sendSuccess(res, { message: 'Code verified', data: { resetToken: result.resetToken } });
}

export async function resetPassword(req, res) {
  await authService.resetPassword(req.body);
  clearAuthCookies(res);
  sendSuccess(res, { message: 'Password reset successfully. Please log in.' });
}
