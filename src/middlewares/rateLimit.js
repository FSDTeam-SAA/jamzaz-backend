import rateLimit from 'express-rate-limit';

import { env } from '../config/env.js';

function limiter({ windowMinutes, limit, message }) {
  return rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: () => env.isTest,
    handler: (_req, res) => {
      res.status(429).json({ success: false, message, code: 'RATE_LIMITED' });
    },
  });
}

/** Login / signup: slows down password guessing. */
export const authLimiter = limiter({
  windowMinutes: 15,
  limit: 10,
  message: 'Too many attempts. Please try again in 15 minutes.',
});

/** Forgot password, OTP verify / resend, reset password. */
export const otpLimiter = limiter({
  windowMinutes: 15,
  limit: 8,
  message: 'Too many requests. Please try again in 15 minutes.',
});

/** Contact form: stops spam floods. */
export const contactLimiter = limiter({
  windowMinutes: 60,
  limit: 5,
  message: 'You have sent several messages already. Please try again later.',
});
