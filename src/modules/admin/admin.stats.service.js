import { MARKETPLACES } from '../../config/constants.js';
import { ActivityLog } from '../../models/ActivityLog.js';
import { Payment } from '../../models/Payment.js';
import { Product } from '../../models/Product.js';
import { fullName, User } from '../../models/User.js';
import {
  addUtcMonths,
  DAY_MS,
  daysAgo,
  formatLabel,
  HOUR_MS,
  percentChange,
  startOfUtcDay,
  startOfUtcHour,
  startOfUtcMonth,
} from '../../utils/dates.js';

const toPounds = (pence) => Math.round(pence) / 100;

/** Bucket start dates, oldest first. */
const BUCKETS = {
  hour: (now, i) => new Date(startOfUtcHour(now).getTime() - i * HOUR_MS),
  day: (now, i) => new Date(startOfUtcDay(now).getTime() - i * DAY_MS),
  month: (now, i) => addUtcMonths(startOfUtcMonth(now), -i),
};

function bucketStarts(unit, count, now = new Date()) {
  return Array.from({ length: count }, (_, index) => BUCKETS[unit](now, count - 1 - index));
}

/**
 * Sums (or counts) documents per time bucket and returns one value per bucket
 * start, filling empty buckets with 0.
 */
async function seriesByBucket(Model, { match = {}, dateField = 'createdAt', unit, starts, sumField }) {
  const rows = await Model.aggregate([
    { $match: { ...match, [dateField]: { $gte: starts[0] } } },
    {
      $group: {
        _id: { $dateTrunc: { date: `$${dateField}`, unit, timezone: 'UTC' } },
        value: { $sum: sumField ? `$${sumField}` : 1 },
      },
    },
  ]);
  const byStart = new Map(rows.map((row) => [row._id.getTime(), row.value]));
  return starts.map((start) => byStart.get(start.getTime()) ?? 0);
}

// ---------------------------------------------------------------------------
// Overview stat cards
// ---------------------------------------------------------------------------

async function revenueCard() {
  const starts = bucketStarts('month', 8);
  const [series, [totals]] = await Promise.all([
    seriesByBucket(Payment, { match: { status: 'paid' }, dateField: 'paidAt', unit: 'month', starts, sumField: 'amount' }),
    Payment.aggregate([{ $match: { status: 'paid' } }, { $group: { _id: null, total: { $sum: '$amount' } } }]),
  ]);

  return {
    total: toPounds(totals?.total ?? 0),
    currency: 'GBP',
    changePct: percentChange(series.at(-1), series.at(-2)),
    changeLabel: 'from last month',
    sparkline: series.map(toPounds),
  };
}

async function productsCard() {
  const now = Date.now();
  // Total product count at the end of each of the last 8 weeks (last point = now).
  const series = await Promise.all(
    Array.from({ length: 8 }, (_, index) =>
      Product.countDocuments({ createdAt: { $lte: new Date(now - (7 - index) * 7 * DAY_MS) } }),
    ),
  );

  return {
    total: series.at(-1),
    changePct: percentChange(series.at(-1), series.at(-2)),
    changeLabel: 'from last week',
    sparkline: series,
  };
}

async function clicksCard() {
  const starts = bucketStarts('day', 8);
  const [series, total] = await Promise.all([
    seriesByBucket(ActivityLog, { match: { action: 'view_product' }, unit: 'day', starts }),
    ActivityLog.countDocuments({ action: 'view_product' }),
  ]);

  return {
    total,
    changePct: percentChange(series.at(-1), series.at(-2)),
    changeLabel: 'from yesterday',
    sparkline: series,
  };
}

export async function getStats() {
  const [revenue, products, clicks] = await Promise.all([revenueCard(), productsCard(), clicksCard()]);
  return { revenue, products, clicks };
}

// ---------------------------------------------------------------------------
// Revenue trend chart
// ---------------------------------------------------------------------------

const REVENUE_RANGE_CONFIG = {
  daily: { unit: 'hour', count: 24, label: 'hour' },
  weekly: { unit: 'day', count: 7, label: 'weekday' },
  monthly: { unit: 'day', count: 30, label: 'dayMonth' },
  yearly: { unit: 'month', count: 12, label: 'month' },
};

export async function getRevenueTrend(range) {
  const config = REVENUE_RANGE_CONFIG[range];
  const starts = bucketStarts(config.unit, config.count);
  const series = await seriesByBucket(Payment, {
    match: { status: 'paid' },
    dateField: 'paidAt',
    unit: config.unit,
    starts,
    sumField: 'amount',
  });

  const points = starts.map((start, index) => ({
    label: formatLabel(start, config.label),
    date: start,
    value: toPounds(series[index]),
  }));

  return {
    range,
    currency: 'GBP',
    total: toPounds(series.reduce((sum, value) => sum + value, 0)),
    points,
  };
}

// ---------------------------------------------------------------------------
// New users per month chart
// ---------------------------------------------------------------------------

export async function getUsersChart(months) {
  // One extra month so the first visible bar also has a % change.
  const starts = bucketStarts('month', months + 1);
  const series = await seriesByBucket(User, { match: { role: 'user' }, unit: 'month', starts });

  const points = starts.slice(1).map((start, index) => ({
    label: formatLabel(start, 'month'),
    date: start,
    count: series[index + 1],
    changePct: percentChange(series[index + 1], series[index]),
  }));

  return {
    months,
    rangeLabel: `${formatLabel(starts[1], 'monthYear')} – ${formatLabel(starts.at(-1), 'monthYear')}`,
    total: points.reduce((sum, point) => sum + point.count, 0),
    points,
  };
}

// ---------------------------------------------------------------------------
// Recent activity feed
// ---------------------------------------------------------------------------

const ACTIVITY_TITLES = {
  signup: 'New User Registered',
  subscription_updated: 'Subscription Updated',
  product_updated: 'Product Updated',
  user_banned: 'User Banned',
  user_unbanned: 'User Unbanned',
};

export async function getRecentActivity({ days, limit }) {
  const logs = await ActivityLog.find({
    action: { $in: Object.keys(ACTIVITY_TITLES) },
    createdAt: { $gte: daysAgo(days) },
  })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit)
    .populate('user', 'firstName lastName')
    .populate('product', 'title adminOverrides marketplace')
    .lean();

  return logs.map((log) => {
    let subtitle = 'Deleted user';
    if (log.product) {
      subtitle = `${log.product.adminOverrides?.title || log.product.title} · ${MARKETPLACES[log.product.marketplace]}`;
    } else if (log.user) {
      subtitle = fullName(log.user);
    }

    return {
      id: String(log._id),
      action: log.action,
      title: ACTIVITY_TITLES[log.action],
      subtitle,
      createdAt: log.createdAt,
    };
  });
}
