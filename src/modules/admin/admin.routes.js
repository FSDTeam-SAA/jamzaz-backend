import { Router } from 'express';
import { z } from 'zod';

import { requireAuth, requireRole } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { sendSuccess } from '../../utils/response.js';
import { CONTACT_STATUSES } from '../../models/ContactMessage.js';
import { objectIdParam, paginationQuery } from '../../utils/validators.js';
import * as contact from '../contact/contact.service.js';
import { contentKeyParam } from '../content/content.routes.js';
import { CONTENT_SCHEMAS } from '../content/content.schemas.js';
import * as content from '../content/content.service.js';
import * as pages from '../pages/pages.service.js';
import { pageKeyParam, savePageSchema } from '../pages/pages.validation.js';
import * as catalog from './admin.catalog.service.js';
import * as products from './admin.products.service.js';
import * as stats from './admin.stats.service.js';
import * as subscriptions from './admin.subscriptions.service.js';
import * as users from './admin.users.service.js';
import {
  listProductsQuery,
  listSubscriptionsQuery,
  listUsersQuery,
  recentActivityQuery,
  revenueTrendQuery,
  categoryCreateSchema,
  categoryUpdateSchema,
  updateProductSchema,
  usersChartQuery,
} from './admin.validation.js';

const router = Router();

router.use(requireAuth, requireRole('admin'));

// --- Overview --------------------------------------------------------------
router.get('/stats', async (_req, res) => {
  sendSuccess(res, { data: await stats.getStats() });
});

router.get('/revenue-trend', validate({ query: revenueTrendQuery }), async (req, res) => {
  sendSuccess(res, { data: await stats.getRevenueTrend(req.validatedQuery.range) });
});

router.get('/users-chart', validate({ query: usersChartQuery }), async (req, res) => {
  sendSuccess(res, { data: await stats.getUsersChart(req.validatedQuery.months) });
});

router.get('/recent-activity', validate({ query: recentActivityQuery }), async (req, res) => {
  sendSuccess(res, { data: await stats.getRecentActivity(req.validatedQuery) });
});

// --- Users -----------------------------------------------------------------
router.get('/users', validate({ query: listUsersQuery }), async (req, res) => {
  sendSuccess(res, await users.listUsers(req.validatedQuery));
});

router.patch('/users/:id/ban', validate({ params: objectIdParam }), async (req, res) => {
  const data = await users.setUserStatus(req.user, req.validatedParams.id, 'suspended');
  sendSuccess(res, { message: 'User banned', data });
});

router.patch('/users/:id/unban', validate({ params: objectIdParam }), async (req, res) => {
  const data = await users.setUserStatus(req.user, req.validatedParams.id, 'active');
  sendSuccess(res, { message: 'User unbanned', data });
});

// --- Products --------------------------------------------------------------
router.get('/products', validate({ query: listProductsQuery }), async (req, res) => {
  sendSuccess(res, await products.listProducts(req.validatedQuery));
});

router.patch(
  '/products/:id',
  validate({ params: objectIdParam, body: updateProductSchema }),
  async (req, res) => {
    const data = await products.updateProduct(req.user, req.validatedParams.id, req.body);
    sendSuccess(res, { message: 'Product updated', data });
  },
);

router.get('/categories', async (_req, res) => {
  sendSuccess(res, { data: await catalog.listCategoriesWithCounts() });
});

router.post('/categories', validate({ body: categoryCreateSchema }), async (req, res) => {
  sendSuccess(res, { status: 201, message: 'Category added', data: await catalog.createCategory(req.user, req.body) });
});

router.patch('/categories/:id', validate({ params: objectIdParam, body: categoryUpdateSchema }), async (req, res) => {
  sendSuccess(res, { message: 'Category updated', data: await catalog.updateCategory(req.user, req.validatedParams.id, req.body) });
});

// --- Data refresh (48 h) -----------------------------------------------------
router.get('/refresh', async (_req, res) => {
  sendSuccess(res, { data: await catalog.getRefreshStatus() });
});

router.post('/refresh', async (req, res) => {
  sendSuccess(res, { status: 202, message: 'Refresh started', data: await catalog.startManualRefresh(req.user) });
});

// --- Contact messages ----------------------------------------------------------
router.get('/messages', validate({ query: z.object({ ...paginationQuery, status: z.enum(CONTACT_STATUSES).optional() }) }), async (req, res) => {
  sendSuccess(res, await contact.listMessages(req.validatedQuery));
});

router.patch(
  '/messages/:id',
  validate({ params: objectIdParam, body: z.object({ status: z.enum(CONTACT_STATUSES) }) }),
  async (req, res) => {
    sendSuccess(res, { message: 'Message updated', data: await contact.setMessageStatus(req.validatedParams.id, req.body.status) });
  },
);

router.delete('/messages/:id', validate({ params: objectIdParam }), async (req, res) => {
  await contact.deleteMessage(req.validatedParams.id);
  sendSuccess(res, { message: 'Message deleted' });
});

// --- About page and FAQ -------------------------------------------------------------
router.get('/content/:key', validate({ params: contentKeyParam }), async (req, res) => {
  sendSuccess(res, { data: await content.getContentForAdmin(req.validatedParams.key) });
});

router.put('/content/:key', validate({ params: contentKeyParam }), async (req, res) => {
  const { key } = req.validatedParams;
  const data = CONTENT_SCHEMAS[key].parse(req.body?.data ?? {});
  sendSuccess(res, { message: 'Saved', data: await content.saveContent(req.user, key, data) });
});

router.delete('/content/:key', validate({ params: contentKeyParam }), async (req, res) => {
  sendSuccess(res, { message: 'Back to the starter text', data: await content.resetContent(req.validatedParams.key) });
});

// --- Legal pages (Terms & Conditions, Privacy Policy) -------------------------
router.get('/pages/:key', validate({ params: pageKeyParam }), async (req, res) => {
  sendSuccess(res, { data: await pages.getPageForAdmin(req.validatedParams.key) });
});

router.put('/pages/:key', validate({ params: pageKeyParam, body: savePageSchema }), async (req, res) => {
  const data = await pages.savePage(req.user, req.validatedParams.key, req.body);
  sendSuccess(res, { message: 'Page saved', data });
});

// --- Subscriptions ---------------------------------------------------------
// Block / unblock is intentionally not here yet (decided later, with Stripe).
router.get('/subscriptions', validate({ query: listSubscriptionsQuery }), async (req, res) => {
  sendSuccess(res, await subscriptions.listSubscriptions(req.validatedQuery));
});

export default router;
