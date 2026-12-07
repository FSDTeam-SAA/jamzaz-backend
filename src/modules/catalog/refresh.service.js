/**
 * The 48-hour refresh: for every marketplace × active category, fetch the best
 * sellers from the provider, save products and a snapshot, score them, and
 * rewrite the Top 10 lists. Also builds the overall ("all categories") Top 10.
 */
import {
  ALL_CATEGORIES,
  FETCH_N,
  MARKETPLACE_IDS,
  REFRESH_INTERVAL_HOURS,
  REFRESH_STALE_MINUTES,
  TOP_N,
} from '../../config/constants.js';
import { logActivity } from '../../models/ActivityLog.js';
import { Category, slugify } from '../../models/Category.js';
import { Product } from '../../models/Product.js';
import { ProductSnapshot } from '../../models/ProductSnapshot.js';
import { Ranking } from '../../models/Ranking.js';
import { RefreshRun } from '../../models/RefreshRun.js';
import { notify } from '../../realtime/socket.js';
import { ApiError } from '../../utils/ApiError.js';
import { getProvider } from './providers/index.js';

import { computeTrendScore } from './trendScore.js';

const HOUR = 60 * 60 * 1000;

export async function activeCategories() {
  const categories = await Category.find({ active: { $ne: false } }).sort({ sortOrder: 1, name: 1 }).lean();
  return categories.map((category) => ({ name: category.name, slug: category.slug ?? slugify(category.name) }));
}

/** Marks runs that died mid-way (server restart) as failed, so they do not block new runs. */
async function clearStaleRuns() {
  await RefreshRun.updateMany(
    { status: 'running', startedAt: { $lt: new Date(Date.now() - REFRESH_STALE_MINUTES * 60 * 1000) } },
    { $set: { status: 'failed', finishedAt: new Date() }, $push: { failures: { message: 'Run did not finish (server stopped?)' } } },
  );
}

export async function getRunningRun() {
  await clearStaleRuns();
  return RefreshRun.findOne({ status: 'running' }).sort({ startedAt: -1 }).lean();
}

export async function getLastFinishedRun() {
  return RefreshRun.findOne({ status: { $in: ['success', 'partial'] } }).sort({ startedAt: -1 }).lean();
}

export function nextRefreshAt(lastRun) {
  if (!lastRun) return null;
  return new Date(new Date(lastRun.startedAt).getTime() + REFRESH_INTERVAL_HOURS * HOUR);
}

/** Saves one fetched product and its snapshot; returns the scored entry. */
async function saveProduct({ item, marketplace, category, run, takenAt, maxEstSales }) {
  const existing = await Product.findOne({ marketplace, externalId: item.externalId }).select('_id').lean();
  const previous = existing
    ? await ProductSnapshot.findOne({ product: existing._id }).sort({ takenAt: -1 }).lean()
    : null;

  const trendScore = computeTrendScore(item, previous, { maxEstSales, listSize: FETCH_N });

  const product = await Product.findOneAndUpdate(
    { marketplace, externalId: item.externalId },
    {
      $set: {
        title: item.title,
        image: item.image ?? undefined,
        link: item.link ?? undefined,
        category: category.name,
        latest: {
          price: item.price,
          currency: item.currency,
          rank: item.rank,
          rating: item.rating,
          reviewCount: item.reviewCount,
          estSales: item.estSales,
        },
        trendScore,
        lastSeenAt: takenAt,
      },
    },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  );

  await ProductSnapshot.create({
    product: product._id,
    run: run._id,
    marketplace,
    category: category.name,
    rank: item.rank,
    price: item.price,
    currency: item.currency,
    rating: item.rating,
    reviewCount: item.reviewCount,
    estSales: item.estSales,
    trendScore,
    takenAt,
  });

  return { product: product._id, rank: item.rank, trendScore };
}

function isUsable(item) {
  return item && typeof item.externalId === 'string' && item.externalId && typeof item.title === 'string' && item.title;
}

/**
 * Runs a full refresh. Throws 409 if one is already running.
 * @param {{ trigger: 'schedule'|'manual'|'script', triggeredBy?: import('mongoose').Types.ObjectId, providerName?: string, at?: Date }} options
 *   `at` back-dates the run (used only by the demo seed to build chart history).
 */
export async function runRefresh({ trigger, triggeredBy, providerName, at } = {}) {
  if (await getRunningRun()) {
    throw ApiError.conflict('A data refresh is already running. Please wait for it to finish.', {
      code: 'REFRESH_RUNNING',
    });
  }

  const provider = getProvider(providerName);
  const categories = await activeCategories();
  const takenAt = at ? new Date(at) : new Date();
  let run;
  try {
    run = await RefreshRun.create({ trigger, triggeredBy, provider: provider.name, startedAt: takenAt });
  } catch (error) {
    if (error?.code === 11000) {
      throw ApiError.conflict('A data refresh is already running. Please wait for it to finish.', { code: 'REFRESH_RUNNING' });
    }
    throw error;
  }
  notify.admins(['refresh'], 'refresh_started');

  const stats = [];
  const failures = [];
  let totalLists = 0;
  let failedLists = 0;

  try {
    for (const marketplace of MARKETPLACE_IDS) {
      const seen = new Map(); // productId → best entry, for the overall list
      const stat = { marketplace, lists: 0, products: 0, failedLists: 0 };

      for (const category of categories) {
        totalLists += 1;
        try {
          const items = (await provider.fetchList({ marketplace, category, limit: FETCH_N, now: takenAt.getTime() })).filter(isUsable);
          if (items.length === 0) throw new Error('The data provider returned no products');

          const maxEstSales = Math.max(0, ...items.map((item) => item.estSales ?? 0));
          const entries = [];
          for (const item of items) {
            entries.push(await saveProduct({ item, marketplace, category, run, takenAt, maxEstSales }));
          }

          // Category Top 10 = the marketplace's own best-seller order.
          const top = entries.sort((a, b) => a.rank - b.rank).slice(0, TOP_N);
          await Ranking.findOneAndUpdate(
            { marketplace, category: category.slug },
            { $set: { items: top.map((entry, i) => ({ ...entry, rank: i + 1 })), run: run._id, refreshedAt: takenAt } },
            { upsert: true },
          );

          for (const entry of entries) {
            const key = String(entry.product);
            if (!seen.has(key) || seen.get(key).trendScore < entry.trendScore) seen.set(key, entry);
          }
          stat.lists += 1;
          stat.products += entries.length;
        } catch (error) {
          failedLists += 1;
          stat.failedLists += 1;
          failures.push({ marketplace, category: category.name, message: String(error?.message ?? error).slice(0, 300) });
        }
      }

      // Overall Top 10: ranks from different categories are not comparable,
      // so the overall list is ordered by trend score.
      if (seen.size > 0) {
        const overall = [...seen.values()].sort((a, b) => b.trendScore - a.trendScore).slice(0, TOP_N);
        await Ranking.findOneAndUpdate(
          { marketplace, category: ALL_CATEGORIES },
          { $set: { items: overall.map((entry, i) => ({ ...entry, rank: i + 1 })), run: run._id, refreshedAt: takenAt } },
          { upsert: true },
        );
      }
      stats.push(stat);
    }
  } catch (error) {
    failures.push({ message: String(error?.message ?? error).slice(0, 300) });
    failedLists = totalLists || 1;
  }

  let status = 'success';
  if (totalLists === 0) {
    status = 'failed';
    failures.push({ message: 'No active categories. Add or enable categories in the admin dashboard.' });
  } else if (failedLists === totalLists) status = 'failed';
  else if (failedLists > 0) status = 'partial';

  const finished = await RefreshRun.findByIdAndUpdate(
    run._id,
    { $set: { status, stats, failures, finishedAt: new Date() } },
    { returnDocument: 'after' },
  ).lean();

  await logActivity({
    actor: triggeredBy,
    action: 'data_refreshed',
    meta: { status, trigger, lists: totalLists - failedLists, failedLists },
  });

  return finished;
}
