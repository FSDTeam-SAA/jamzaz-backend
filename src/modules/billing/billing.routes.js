import { Router } from 'express';

import { CURRENCY, TRIAL_DAYS } from '../../config/constants.js';
import { env } from '../../config/env.js';
import { requireAuth } from '../../middlewares/auth.js';
import { sendSuccess } from '../../utils/response.js';
import { getAccess, plansFor } from './access.service.js';

const router = Router();

/** What the signed-in user can see, plus the plans and their Subscribe links. */
router.get('/access', requireAuth, async (req, res) => {
  sendSuccess(res, {
    data: {
      access: await getAccess(req.user),
      plans: plansFor(req.user),
      currency: CURRENCY,
      trialDays: TRIAL_DAYS,
      portalUrl: env.STRIPE_PORTAL_URL ?? null,
    },
  });
});

export default router;
