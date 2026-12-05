import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';

import { requireAuth } from '../../middlewares/auth.js';
import { authLimiter } from '../../middlewares/rateLimit.js';
import { validate } from '../../middlewares/validate.js';
import { logActivity } from '../../models/ActivityLog.js';
import { toPublicUser, User } from '../../models/User.js';
import { ApiError } from '../../utils/ApiError.js';
import { setAuthCookies } from '../../utils/authCookies.js';
import { sendSuccess } from '../../utils/response.js';
import { objectIdParam, paginationQuery } from '../../utils/validators.js';
import { createSession, hashPassword, revokeAllSessions } from '../auth/auth.service.js';
import { requireAccess } from '../billing/access.service.js';
import { listMyActivity, listSaved, saveProduct, unsaveProduct } from './users.saved.service.js';
import { changePasswordSchema, updateProfileSchema } from './users.validation.js';

const router = Router();

router.use(requireAuth);

// --- Saved products ("My products") ------------------------------------------
const saveBody = z.object({ productId: objectIdParam.shape.id });

router.get('/me/saved', requireAccess, async (req, res) => {
  sendSuccess(res, { data: await listSaved(req.user._id) });
});

router.post('/me/saved', requireAccess, validate({ body: saveBody }), async (req, res) => {
  sendSuccess(res, { message: 'Saved', data: await saveProduct(req.user._id, req.body.productId) });
});

router.delete('/me/saved/:id', validate({ params: objectIdParam }), async (req, res) => {
  sendSuccess(res, { message: 'Removed', data: await unsaveProduct(req.user._id, req.validatedParams.id) });
});

// --- Activity -------------------------------------------------------------------
router.get('/me/activity', validate({ query: z.object({ page: paginationQuery.page, limit: paginationQuery.limit, type: z.enum(['products', 'account', 'billing']).optional() }) }), async (req, res) => {
  sendSuccess(res, await listMyActivity(req.user._id, req.validatedQuery));
});

router.patch('/me', validate({ body: updateProfileSchema }), async (req, res) => {
  req.user.set(req.body);
  await req.user.save();
  sendSuccess(res, { message: 'Profile updated', data: toPublicUser(req.user) });
});

router.patch('/me/password', authLimiter, validate({ body: changePasswordSchema }), async (req, res) => {
  const user = await User.findById(req.user._id).select('+passwordHash');

  if (!(await bcrypt.compare(req.body.currentPassword, user.passwordHash))) {
    throw ApiError.badRequest('Current password is incorrect', {
      code: 'INVALID_PASSWORD',
      errors: { currentPassword: 'Current password is incorrect' },
    });
  }

  user.passwordHash = await hashPassword(req.body.newPassword);
  await user.save();

  // Sign out every other device, keep this one logged in with a fresh session.
  await revokeAllSessions(user._id);
  setAuthCookies(res, await createSession(user, { userAgent: req.get('user-agent'), ip: req.ip }));
  await logActivity({ user: user._id, action: 'password_changed' });

  sendSuccess(res, { message: 'Password changed successfully' });
});

export default router;
