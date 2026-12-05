import { z } from 'zod';

import { OTP_PURPOSES } from '../../config/constants.js';
import { emailField, nameField, passwordField } from '../../utils/validators.js';

const passwordsMatch = (field) => (data) => data[field] === data.confirmPassword;
const mismatch = { message: 'Passwords do not match', path: ['confirmPassword'] };

export const signupSchema = z
  .object({
    firstName: nameField('First name'),
    lastName: nameField('Last name'),
    email: emailField,
    password: passwordField,
    confirmPassword: z.string({ error: 'Please confirm your password' }),
  })
  .refine(passwordsMatch('password'), mismatch);

export const loginSchema = z.object({
  email: emailField,
  password: z.string({ error: 'Password is required' }).min(1, 'Password is required').max(128),
});

export const emailOnlySchema = z.object({ email: emailField });

export const verifyOtpSchema = z.object({
  email: emailField,
  otp: z.string({ error: 'Code is required' }).regex(/^\d{6}$/, 'Enter the 6-digit code'),
  purpose: z.enum(OTP_PURPOSES).default('reset'),
});

export const resendOtpSchema = z.object({
  email: emailField,
  purpose: z.enum(OTP_PURPOSES).default('reset'),
});

export const resetPasswordSchema = z
  .object({
    email: emailField,
    token: z.string({ error: 'Reset token is required' }).min(20, 'Invalid reset token').max(200),
    newPassword: passwordField,
    confirmPassword: z.string({ error: 'Please confirm your password' }),
  })
  .refine(passwordsMatch('newPassword'), mismatch);
