import { env } from '../../config/env.js';
import { logActivity } from '../../models/ActivityLog.js';
import { Category, slugify, toPublicCategory } from '../../models/Category.js';
import { Product } from '../../models/Product.js';
import { RefreshRun, toPublicRun } from '../../models/RefreshRun.js';
import { ApiError } from '../../utils/ApiError.js';
import { describePlan, resolveProviderPlan } from '../catalog/providers/index.js';
import { getLastFinishedRun, getRunningRun, nextRefreshAt, runRefresh } from '../catalog/refresh.service.js';

// --- Data refresh -----------------------------------------------------------------

export async function getRefreshStatus() {
  const plan = resolveProviderPlan();
  const [running, last, recent] = await Promise.all([
    getRunningRun(),
    getLastFinishedRun(),
    RefreshRun.find().sort({ startedAt: -1 }).limit(10).lean(),
  ]);
  return {
    provider: describePlan(plan),
    // True while any marketplace still shows demo data.
    isDemoData: Object.values(plan).includes('demo'),
    schedulerOn: env.REFRESH_SCHEDULER,
    running: toPublicRun(running),
    lastSuccess: toPublicRun(last),
    nextRefreshAt: nextRefreshAt(last),
    recent: recent.map(toPublicRun),
  };
}

/** Starts a refresh in the background and returns at once; the admin page polls the status. */
export async function startManualRefresh(admin) {
  if (await getRunningRun()) {
    throw ApiError.conflict('A data refresh is already running. Please wait for it to finish.', { code: 'REFRESH_RUNNING' });
  }
  runRefresh({ trigger: 'manual', triggeredBy: admin._id }).catch((error) => {
    if (error?.code !== 'REFRESH_RUNNING') console.error('[refresh] manual run failed:', error?.message ?? error);
  });
  return { started: true };
}

// --- Categories ---------------------------------------------------------------------

export async function listCategoriesWithCounts() {
  const [categories, counts] = await Promise.all([
    Category.find().sort({ sortOrder: 1, name: 1 }).lean(),
    Product.aggregate([{ $group: { _id: { $ifNull: ['$adminOverrides.category', '$category'] }, count: { $sum: 1 } } }]),
  ]);
  const countByName = new Map(counts.map((row) => [row._id, row.count]));
  return categories.map((category) => ({ ...toPublicCategory(category), productCount: countByName.get(category.name) ?? 0 }));
}

export async function createCategory(admin, { name }) {
  const slug = slugify(name);
  if (await Category.exists({ $or: [{ name }, { slug }] })) {
    throw ApiError.conflict('This category already exists', { errors: { name: 'This category already exists' } });
  }
  const last = await Category.findOne().sort({ sortOrder: -1 }).lean();
  const category = await Category.create({ name, slug, sortOrder: (last?.sortOrder ?? 0) + 1 });
  await logActivity({ actor: admin._id, action: 'product_updated', meta: { category: name, change: 'category_created' } });
  return toPublicCategory(category);
}

export async function updateCategory(admin, id, { name, active }) {
  const category = await Category.findById(id);
  if (!category) throw ApiError.notFound('Category not found');

  if (name && name !== category.name) {
    const slug = slugify(name);
    if (await Category.exists({ _id: { $ne: category._id }, $or: [{ name }, { slug }] })) {
      throw ApiError.conflict('This category already exists', { errors: { name: 'This category already exists' } });
    }
    // Keep products pointing at the renamed category.
    await Promise.all([
      Product.updateMany({ category: category.name }, { $set: { category: name } }),
      Product.updateMany({ 'adminOverrides.category': category.name }, { $set: { 'adminOverrides.category': name } }),
    ]);
    // The slug stays the same so existing Top 10 lists keep working.
    category.name = name;
  }
  if (typeof active === 'boolean') category.active = active;
  await category.save();

  await logActivity({ actor: admin._id, action: 'product_updated', meta: { category: category.name, change: 'category_updated', active: category.active } });
  return toPublicCategory(category);
}
