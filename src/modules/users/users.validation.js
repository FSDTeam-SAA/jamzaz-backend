import { z } from 'zod';

import { nameField, passwordField } from '../../utils/validators.js';

export const updateProfileSchema = z.object({
  firstName: nameField('First name', 1),
  lastName: z.string().trim().max(50, 'Last name must be at most 50 characters').default(''),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string({ error: 'Current password is required' }).min(1, 'Current password is required'),
    newPassword: passwordField,
  })
  .refine((data) => data.currentPassword !== data.newPassword, {
    message: 'New password must be different from the current one',
    path: ['newPassword'],
  });
