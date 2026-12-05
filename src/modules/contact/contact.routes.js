import { Router } from 'express';
import { z } from 'zod';

import { contactLimiter } from '../../middlewares/rateLimit.js';
import { validate } from '../../middlewares/validate.js';
import { sendSuccess } from '../../utils/response.js';
import { verifyAccessToken } from '../../utils/jwt.js';
import { ACCESS_COOKIE } from '../../utils/authCookies.js';
import { emailField } from '../../utils/validators.js';
import { createMessage } from './contact.service.js';

const contactSchema = z.object({
  firstName: z.string({ error: 'First name is required' }).trim().min(1, 'First name is required').max(50, 'Too long'),
  lastName: z.string({ error: 'Last name is required' }).trim().min(1, 'Last name is required').max(50, 'Too long'),
  email: emailField,
  phone: z
    .string()
    .trim()
    .max(30, 'Phone number is too long')
    .regex(/^[+()\d\s-]*$/, 'Use numbers, spaces, +, - or brackets only')
    .optional()
    .default(''),
  message: z.string({ error: 'Write a message' }).trim().min(10, 'Please write at least 10 characters').max(2000, 'Keep it under 2000 characters'),
});

// Public: the website's Contact page.
const router = Router();

router.post('/', contactLimiter, validate({ body: contactSchema }), async (req, res) => {
  const userId = verifyAccessToken(req.cookies?.[ACCESS_COOKIE])?.sub ?? null;
  await createMessage(req.body, userId);
  sendSuccess(res, { status: 201, message: 'Thanks! Your message has been sent. We will reply by email.' });
});

export default router;
