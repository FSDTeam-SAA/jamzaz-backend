import { Router } from 'express';

import { requireAuth } from '../../middlewares/auth.js';
import { authLimiter, otpLimiter } from '../../middlewares/rateLimit.js';
import { validate } from '../../middlewares/validate.js';
import * as controller from './auth.controller.js';
import {
  emailOnlySchema,
  loginSchema,
  resendOtpSchema,
  resetPasswordSchema,
  signupSchema,
  verifyOtpSchema,
} from './auth.validation.js';

const router = Router();

router.post('/signup', authLimiter, validate({ body: signupSchema }), controller.signup);
router.post('/login', authLimiter, validate({ body: loginSchema }), controller.login);
router.post('/refresh', controller.refresh);
router.post('/logout', controller.logout);
router.get('/me', requireAuth, controller.me);

router.post('/forgot-password', otpLimiter, validate({ body: emailOnlySchema }), controller.forgotPassword);
router.post('/resend-otp', otpLimiter, validate({ body: resendOtpSchema }), controller.resendOtp);
router.post('/verify-otp', otpLimiter, validate({ body: verifyOtpSchema }), controller.verifyOtp);
router.post('/reset-password', otpLimiter, validate({ body: resetPasswordSchema }), controller.resetPassword);

export default router;
