import { z } from 'zod';

import { MARKETPLACE_IDS, PLAN_IDS, SUBSCRIPTION_STATUSES, USER_STATUSES } from '../../config/constants.js';
import { paginationQuery } from '../../utils/validators.js';

export const REVENUE_RANGES = ['daily', 'weekly', 'monthly', 'yearly'];

export const revenueTrendQuery = z.object({
  range: z.enum(REVENUE_RANGES).default('yearly'),
});

export const usersChartQuery = z.object({
  months: z.coerce.number().int().min(1).max(24).default(6),
});

export const recentActivityQuery = z.object({
  days: z.coerce.number().int().min(1).max(365).default(7),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

export const listUsersQuery = z.object({
  ...paginationQuery,
  status: z.enum(USER_STATUSES).optional(),
});

export const PRODUCT_SORTS = ['trend', 'newest', 'price_high', 'price_low', 'name'];

export const listProductsQuery = z.object({
  ...paginationQuery,
  marketplace: z.enum(MARKETPLACE_IDS).optional(),
  category: z.string().trim().min(1).max(60).optional(),
  edited: z.enum(['yes', 'no']).optional(),
  sort: z.enum(PRODUCT_SORTS).default('trend'),
});

export const updateProductSchema = z.object({
  name: z
    .string({ error: 'Product name is required' })
    .trim()
    .min(2, 'Product name must be at least 2 characters')
    .max(200, 'Product name must be at most 200 characters'),
  category: z.string({ error: 'Category is required' }).trim().min(1, 'Category is required').max(60),
});

export const listSubscriptionsQuery = z.object({
  ...paginationQuery,
  plan: z.enum(PLAN_IDS).optional(),
  status: z.enum(SUBSCRIPTION_STATUSES).optional(),
});

const categoryName = z
  .string({ error: 'Category name is required' })
  .trim()
  .min(2, 'Category name must be at least 2 characters')
  .max(60, 'Category name must be at most 60 characters');

export const categoryCreateSchema = z.object({ name: categoryName });

export const categoryUpdateSchema = z
  .object({ name: categoryName.optional(), active: z.boolean().optional() })
  .refine((value) => value.name !== undefined || value.active !== undefined, { message: 'Nothing to update' });
