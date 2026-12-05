import { ActivityLog, logActivity } from '../../models/ActivityLog.js';
import { Product, displayName, toPublicProduct } from '../../models/Product.js';
import { ProductSnapshot } from '../../models/ProductSnapshot.js';
import { SavedProduct } from '../../models/SavedProduct.js';
import { ApiError } from '../../utils/ApiError.js';
import { buildPagination, parsePagination } from '../../utils/response.js';

/** "My products": what the user follows, and how each one moved since they saved it. */
export async function listSaved(userId) {
  const saved = await SavedProduct.find({ user: userId }).sort({ createdAt: -1 }).populate('product').lean();
  const live = saved.filter((entry) => entry.product);
  const ids = live.map((entry) => entry.product._id);

  const history = ids.length
    ? await ProductSnapshot.aggregate([
        { $match: { product: { $in: ids } } },
        { $sort: { takenAt: -1 } },
        { $group: { _id: '$product', points: { $push: { at: '$takenAt', price: '$price', rank: '$rank', trendScore: '$trendScore' } } } },
        { $project: { points: { $slice: ['$points', 10] } } },
      ])
    : [];
  const historyById = new Map(history.map((row) => [String(row._id), row.points.reverse()]));

  return live.map((entry) => {
    const product = toPublicProduct(entry.product);
    return {
      ...product,
      saved: true,
      savedAt: entry.createdAt,
      savedPrice: entry.savedPrice ?? null,
      savedRank: entry.savedRank ?? null,
      // Positive = price went up / product climbed the list since saving.
      priceChange: entry.savedPrice != null && product.price != null ? Math.round((product.price - entry.savedPrice) * 100) / 100 : null,
      rankChange: entry.savedRank != null && product.salesRank != null ? entry.savedRank - product.salesRank : null,
      history: historyById.get(String(entry.product._id)) ?? [],
    };
  });
}

export async function saveProduct(userId, productId) {
  const product = await Product.findById(productId).lean();
  if (!product) throw ApiError.notFound('Product not found');

  const result = await SavedProduct.updateOne(
    { user: userId, product: product._id },
    { $setOnInsert: { savedPrice: product.latest?.price, savedRank: product.latest?.rank } },
    { upsert: true },
  );
  if (result.upsertedCount) {
    await logActivity({ user: userId, product: product._id, action: 'save_product', meta: { name: displayName(product) } });
  }
  return { productId: String(product._id), saved: true };
}

export async function unsaveProduct(userId, productId) {
  const removed = await SavedProduct.findOneAndDelete({ user: userId, product: productId }).populate('product', 'title adminOverrides').lean();
  if (removed) {
    await logActivity({
      user: userId,
      product: productId,
      action: 'unsave_product',
      meta: removed.product ? { name: displayName(removed.product) } : undefined,
    });
  }
  return { productId: String(productId), saved: false };
}

const ACTIVITY_TEXT = {
  signup: 'Created your account',
  login: 'Logged in',
  email_verified: 'Verified your email',
  password_reset: 'Reset your password',
  password_changed: 'Changed your password',
  view_product: 'Viewed a product',
  save_product: 'Saved a product',
  unsave_product: 'Removed a saved product',
  subscription_updated: 'Subscription updated',
  trial_started: 'Started your 3-day free trial',
  payment_received: 'Payment received',
};

// Filter tabs on the Activity page.
export const ACTIVITY_GROUPS = {
  products: ['view_product', 'save_product', 'unsave_product'],
  account: ['signup', 'login', 'email_verified', 'password_reset', 'password_changed'],
  billing: ['subscription_updated', 'trial_started', 'payment_received'],
};

/** The user's own history, in plain words. */
export async function listMyActivity(userId, { type, ...pageQuery }) {
  const { page, limit, skip } = parsePagination(pageQuery);
  const actions = type ? ACTIVITY_GROUPS[type] : Object.keys(ACTIVITY_TEXT);
  const filter = { user: userId, action: { $in: actions } };
  const [total, rows] = await Promise.all([
    ActivityLog.countDocuments(filter),
    ActivityLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate('product', 'title adminOverrides marketplace').lean(),
  ]);

  const data = rows.map((row) => ({
    id: String(row._id),
    action: row.action,
    text: ACTIVITY_TEXT[row.action],
    productId: row.product ? String(row.product._id) : null,
    productName: row.product ? displayName(row.product) : (row.meta?.name ?? null),
    marketplace: row.product?.marketplace ?? null,
    createdAt: row.createdAt,
  }));
  return { data, pagination: buildPagination(page, limit, total) };
}
