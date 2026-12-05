import { Router } from 'express';
import { z } from 'zod';

import { validate } from '../../middlewares/validate.js';
import { sendSuccess } from '../../utils/response.js';
import { CONTENT_KEYS } from './content.schemas.js';
import { getContent } from './content.service.js';

export const contentKeyParam = z.object({ key: z.enum(CONTENT_KEYS) });

// Public: the website reads the About page and FAQ from here.
const router = Router();

router.get('/:key', validate({ params: contentKeyParam }), async (req, res) => {
  sendSuccess(res, { data: await getContent(req.validatedParams.key) });
});

export default router;
