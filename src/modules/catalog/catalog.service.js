import { ALL_CATEGORIES, MARKETPLACE_IDS, MARKETPLACES, REFRESH_INTERVAL_HOURS } from '../../config/constants.js';
import { logActivity } from '../../models/ActivityLog.js';
import { Product, toPublicProduct } from '../../models/Product.js';
import { ProductSnapshot } from '../../models/ProductSnapshot.js';
import { Ranking } from '../../models/Ranking.js';
import { SavedProduct } from '../../models/SavedProduct.js';
import { ApiError } from '../../utils/ApiError.js';
import { activeCategories, getLastFinishedRun, getRunningRun, nextRefreshAt } from './refresh.service.js';

const HISTORY_POINTS = 10;

export async function getMeta() {
  const [categories, lastRun, running] = await Promise.all([activeCategories(), getLastFinishedRun(), getRunningRun()]);
  return {
    marketplaces: MARKETPLACE_IDS.map((id) => ({ id, label: MARKETPLACES[id] })),
    categories,
    lastRefreshedAt: lastRun?.startedAt ?? null,
    nextRefreshAt: nextRefreshAt(lastRun),
    refreshing: Boolean(running),
    refreshIntervalHours: REFRESH_INTERVAL_HOURS,
  };
}

/** Last few snapshots per product, oldest first: { [productId]: [{ at, price, rank, trendScore, reviewCount }] } */
async function historyFor(productIds, points = HISTORY_POINTS) {
  if (productIds.length === 0) return {};
  const rows = await ProductSnapshot.aggregate([
    { $match: { product: { $in: productIds } } },
    { $sort: { takenAt: -1 } },
    { $group: { _id: '$product', points: { $push: { at: '$takenAt', price: '$price', rank: '$rank', trendScore: '$trendScore', reviewCount: '$reviewCount' } } } },
    { $project: { points: { $slice: ['$points', points] } } },
  ]);
  return Object.fromEntries(rows.map((row) => [String(row._id), row.points.reverse()]));
}

async function savedSet(userId, productIds) {
  if (!userId || productIds.length === 0) return new Set();
  const saved = await SavedProduct.find({ user: userId, product: { $in: productIds } }).select('product').lean();
  return new Set(saved.map((s) => String(s.product)));
}

/** Expands a ranking document into products with history and "saved" flags. */
async function expandRanking(ranking, { userId, withHistory = true } = {}) {
  if (!ranking) return [];
  const ids = ranking.items.map((item) => item.product);
  const [products, history, saved] = await Promise.all([
    Product.find({ _id: { $in: ids } }).lean(),
    withHistory ? historyFor(ids) : {},
    savedSet(userId, ids),
  ]);
  const byId = new Map(products.map((p) => [String(p._id), p]));

  return ranking.items
    .filter((item) => byId.has(String(item.product)))
    .sort((a, b) => a.rank - b.rank)
    .map((item) => {
      const id = String(item.product);
      return {
        ...toPublicProduct(byId.get(id)),
        rank: item.rank,
        trendScore: item.trendScore ?? byId.get(id).trendScore ?? 0,
        saved: saved.has(id),
        ...(withHistory ? { history: history[id] ?? [] } : {}),
      };
    });
}

export async function getTopList({ marketplace, category = ALL_CATEGORIES, userId }) {
  const ranking = await Ranking.findOne({ marketplace, category }).lean();
  return {
    marketplace,
    platform: MARKETPLACES[marketplace],
    category,
    refreshedAt: ranking?.refreshedAt ?? null,
    items: await expandRanking(ranking, { userId }),
  };
}

/** The overall Top 10 of every marketplace (dashboard home + Top 1 comparison). */
export async function getOverview({ userId }) {
  const rankings = await Ranking.find({ category: ALL_CATEGORIES, marketplace: { $in: MARKETPLACE_IDS } }).lean();
  const byMarketplace = new Map(rankings.map((r) => [r.marketplace, r]));

  const marketplaces = await Promise.all(
    MARKETPLACE_IDS.map(async (id) => ({
      id,
      platform: MARKETPLACES[id],
      refreshedAt: byMarketplace.get(id)?.refreshedAt ?? null,
      items: await expandRanking(byMarketplace.get(id), { userId, withHistory: true }),
    })),
  );

  return {
    marketplaces,
    topOne: marketplaces.map((m) => ({ marketplace: m.id, platform: m.platform, product: m.items[0] ?? null })),
  };
}

export async function getProductDetail({ productId, userId }) {
  const product = await Product.findById(productId).lean();
  if (!product) throw ApiError.notFound('Product not found');

  const [history, saved] = await Promise.all([historyFor([product._id], 30), savedSet(userId, [product._id])]);
  await logActivity({ user: userId, product: product._id, action: 'view_product' });

  return { ...toPublicProduct(product), saved: saved.has(String(product._id)), history: history[String(product._id)] ?? [] };
}
