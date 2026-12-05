import { z } from 'zod';

import { LEGAL_PAGE_KEYS } from '../../models/LegalPage.js';
import { cleanHtml } from './pages.service.js';

export const pageKeyParam = z.object({ key: z.enum(LEGAL_PAGE_KEYS) });

export const savePageSchema = z.object({
  title: z.string().trim().min(1, 'Add a page title').max(120, 'Keep the title under 120 characters'),
  summary: z.string().trim().max(400, 'Keep the short intro under 400 characters').optional(),
  content: z
    .string()
    .max(90_000, 'The page is too long') // express.json() accepts 100 kB
    .refine((html) => cleanHtml(html).replace(/<[^>]+>/g, '').trim().length > 0, 'The page cannot be empty'),
});
