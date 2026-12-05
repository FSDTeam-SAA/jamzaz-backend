import { Router } from 'express';
import { z } from 'zod';

import { ALL_CATEGORIES, MARKETPLACE_IDS } from '../../config/constants.js';
import { requireAuth } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { sendSuccess } from '../../utils/response.js';
import { objectIdParam } from '../../utils/validators.js';
import { requireAccess, requireCategoryAccess } from '../billing/access.service.js';
import * as catalog from './catalog.service.js';

const router = Router();

const topQuery = z.object({
  marketplace: z.enum(MARKETPLACE_IDS),
  category: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]{1,60}$/)
    .default(ALL_CATEGORIES),
});

router.use(requireAuth);

// Meta is visible even after the trial ends (the lock screen shows "last updated").
router.get('/meta', async (_req, res) => {
  sendSuccess(res, { data: await catalog.getMeta() });
});

router.use(requireAccess);

router.get('/overview', async (req, res) => {
  sendSuccess(res, { data: await catalog.getOverview({ userId: req.user._id }) });
});

router.get('/top', validate({ query: topQuery }), async (req, res) => {
  const { marketplace, category } = req.validatedQuery;
  if (category !== ALL_CATEGORIES) requireCategoryAccess(req);
  sendSuccess(res, { data: await catalog.getTopList({ marketplace, category, userId: req.user._id }) });
});

router.get('/products/:id', validate({ params: objectIdParam }), async (req, res) => {
  sendSuccess(res, { data: await catalog.getProductDetail({ productId: req.validatedParams.id, userId: req.user._id }) });
});

export default router;
