import { Router } from 'express';

import { validate } from '../../middlewares/validate.js';
import { sendSuccess } from '../../utils/response.js';
import { getPage } from './pages.service.js';
import { pageKeyParam } from './pages.validation.js';

// Public: the website reads the Terms and Privacy pages from here.
const router = Router();

router.get('/:key', validate({ params: pageKeyParam }), async (req, res) => {
  sendSuccess(res, { data: await getPage(req.validatedParams.key) });
});

export default router;
