/**
 * Fills the database with clearly-marked DEMO data so the admin dashboard can be
 * built and reviewed before the marketplace APIs and Stripe are connected.
 *
 *   npm run seed:demo             (replace existing demo data)
 *   npm run seed:demo -- --clear  (only remove demo data)
 *
 * Demo users use the reserved "@demo.trendburst.test" domain and cannot log in.
 * Demo products have an externalId starting with "DEMO-". Payment amounts are
 * placeholders, not real prices. Refuses to run with NODE_ENV=production.
 */
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';

import { connectDB, disconnectDB } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { ActivityLog } from '../src/models/ActivityLog.js';
import { DEFAULT_CATEGORIES } from '../src/config/defaultCategories.js';
import { Category, slugify } from '../src/models/Category.js';
import { Payment } from '../src/models/Payment.js';
import { Product } from '../src/models/Product.js';
import { ProductSnapshot } from '../src/models/ProductSnapshot.js';
import { Ranking } from '../src/models/Ranking.js';
import { RefreshRun } from '../src/models/RefreshRun.js';
import { SavedProduct } from '../src/models/SavedProduct.js';
import { runRefresh } from '../src/modules/catalog/refresh.service.js';
import { RefreshToken } from '../src/models/RefreshToken.js';
import { Subscription } from '../src/models/Subscription.js';
import { User } from '../src/models/User.js';
import { randomToken } from '../src/utils/crypto.js';

if (env.isProduction) {
  console.error('Refusing to seed demo data with NODE_ENV=production.');
  process.exit(1);
}

const DEMO_DOMAIN = 'demo.trendburst.test';
const DEMO_PREFIX = 'DEMO-';
const DAY = 24 * 60 * 60 * 1000;
const now = Date.now();

// Deterministic randomness, so every run produces the same demo data.
let seed = 20261203;
function rand() {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const int = (min, max) => Math.floor(rand() * (max - min + 1)) + min;
const pick = (items) => items[Math.floor(rand() * items.length)];
const oid = () => new mongoose.Types.ObjectId();

const CATEGORIES = DEFAULT_CATEGORIES;

// A running API server may start its own refresh at the same time (the
// back-dated demo runs look "overdue" to its scheduler). Wait and retry.
async function refreshWhenFree(at) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      return await runRefresh({ trigger: 'script', providerName: 'demo', at });
    } catch (error) {
      if (error?.code !== 'REFRESH_RUNNING') throw error;
      if (attempt === 0) console.info('Another refresh is running (the API server?). Waiting for it to finish…');
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
  }
  throw new Error('Gave up waiting for the other refresh to finish.');
}
// How many past 48-hour refreshes to simulate, so the line charts have history.
const DEMO_REFRESHES = 6;

const NAMES = [
  ['Sarah', 'Mitchell'], ['John', 'Carter'], ['Aditya', 'Kumar'], ['Josue', 'Ramirez'], ['Parker', 'Lee'],
  ['Johnathon', 'Hughes'], ['Maria', 'Lopez'], ['David', 'Okafor'], ['Emily', 'Clarke'], ['Michael', 'Brown'],
  ['Jessica', 'Patel'], ['Robert', 'Evans'], ['Aisha', 'Rahman'], ['Tom', 'Walsh'], ['Chloe', 'Davies'],
  ['Liam', 'Murphy'], ['Priya', 'Shah'], ['Oliver', 'Wright'], ['Grace', 'Thompson'], ['Daniel', 'Novak'],
  ['Hannah', 'Green'], ['Ethan', 'Wood'], ['Zara', 'Ali'], ['Ben', 'Foster'],
];

// Placeholder amounts in pence — real prices come from Stripe later.
const DEMO_AMOUNTS = {
  basic: { monthly: 999, annual: 9900 },
  basic_addon: { monthly: 1499, annual: 14990 },
};

async function clearDemoData() {
  const users = await User.find({ email: { $regex: `@${DEMO_DOMAIN.replaceAll('.', '\\.')}$` } }).select('_id').lean();
  const products = await Product.find({ externalId: { $regex: `^${DEMO_PREFIX}` } }).select('_id').lean();
  const userIds = users.map((user) => user._id);
  const productIds = products.map((product) => product._id);

  await Promise.all([
    Subscription.deleteMany({ user: { $in: userIds } }),
    Payment.deleteMany({ user: { $in: userIds } }),
    RefreshToken.deleteMany({ user: { $in: userIds } }),
    ActivityLog.deleteMany({ $or: [{ user: { $in: userIds } }, { product: { $in: productIds } }] }),
    ProductSnapshot.deleteMany({ product: { $in: productIds } }),
    SavedProduct.deleteMany({ $or: [{ user: { $in: userIds } }, { product: { $in: productIds } }] }),
    Ranking.deleteMany({ 'items.product': { $in: productIds } }),
    RefreshRun.deleteMany({ provider: 'demo' }),
  ]);
  await Promise.all([User.deleteMany({ _id: { $in: userIds } }), Product.deleteMany({ _id: { $in: productIds } })]);

  return { users: userIds.length, products: productIds.length };
}

function nextPeriod(date, cycle) {
  const next = new Date(date);
  if (cycle === 'annual') next.setUTCFullYear(next.getUTCFullYear() + 1);
  else next.setUTCMonth(next.getUTCMonth() + 1);
  return next;
}

function buildUsersAndBilling(passwordHash, products) {
  const users = [];
  const subscriptions = [];
  const payments = [];
  const activity = [];

  const statuses = ['active', 'active', 'active', 'active', 'active', 'trialing', 'cancelled', 'expired'];

  NAMES.forEach(([firstName, lastName], index) => {
    const userId = oid();
    const subscriptionStatus = statuses[index % statuses.length];
    const ageDays = { trialing: 0, active: int(5, 330), cancelled: int(60, 330), expired: int(60, 330) }[subscriptionStatus];
    const createdAt =
      subscriptionStatus === 'trialing'
        ? new Date(now - int(0, 2) * DAY - int(1, 20) * 3600_000)
        : new Date(now - ageDays * DAY);
    const suspended = index % 9 === 4;

    users.push({
      _id: userId,
      firstName,
      lastName,
      email: `${firstName}.${lastName}`.toLowerCase() + `@${DEMO_DOMAIN}`,
      passwordHash,
      role: 'user',
      status: suspended ? 'suspended' : 'active',
      emailVerified: true,
      lastLoginAt: new Date(now - int(1, 72) * 3600_000),
      createdAt,
      updatedAt: createdAt,
      __v: 0,
    });
    activity.push({ _id: oid(), user: userId, action: 'signup', createdAt });

    // --- Subscription + payments -------------------------------------------
    const plan = rand() < 0.7 ? 'basic' : 'basic_addon';
    const billingCycle = rand() < 0.8 ? 'monthly' : 'annual';
    const trialEndsAt = new Date(createdAt.getTime() + 3 * DAY);
    let endDate = trialEndsAt;

    if (subscriptionStatus !== 'trialing') {
      // Paid periods start when the 3-day trial ends.
      let periodStart = trialEndsAt;
      const stopAt =
        subscriptionStatus === 'active' ? now : Math.min(now - int(1, 20) * DAY, nextPeriod(trialEndsAt, billingCycle).getTime() + int(0, 120) * DAY);
      const subscriptionId = oid();

      while (periodStart.getTime() <= stopAt) {
        payments.push({
          _id: oid(),
          user: userId,
          subscription: subscriptionId,
          amount: DEMO_AMOUNTS[plan][billingCycle],
          currency: 'GBP',
          status: 'paid',
          paidAt: periodStart,
          createdAt: periodStart,
          updatedAt: periodStart,
        });
        periodStart = nextPeriod(periodStart, billingCycle);
      }
      endDate = periodStart;

      activity.push({
        _id: oid(),
        user: userId,
        action: 'subscription_updated',
        meta: { plan, status: 'active' },
        createdAt: trialEndsAt.getTime() <= now ? trialEndsAt : createdAt,
      });

      subscriptions.push({
        _id: subscriptionId,
        user: userId,
        plan,
        billingCycle,
        status: subscriptionStatus,
        startDate: createdAt,
        endDate,
        trialEndsAt,
        createdAt,
        updatedAt: createdAt,
      });
    } else {
      subscriptions.push({
        _id: oid(),
        user: userId,
        plan,
        billingCycle,
        status: 'trialing',
        startDate: createdAt,
        endDate: trialEndsAt,
        trialEndsAt,
        createdAt,
        updatedAt: createdAt,
      });
    }

    // --- Product views (drives Total Clicks and the Usage column) -----------
    const usageProfile = index % 3; // 0 = high, 1 = medium, 2 = low
    const recentViews = suspended ? 0 : [int(55, 90), int(12, 40), int(0, 8)][usageProfile];
    const olderViews = int(5, 40);

    for (let i = 0; i < recentViews + olderViews; i += 1) {
      const ageDays = i < recentViews ? rand() * 7 : 7 + rand() * 23;
      const viewedAt = new Date(Math.max(now - ageDays * DAY, createdAt.getTime()));
      activity.push({ _id: oid(), user: userId, action: 'view_product', product: pick(products)._id, createdAt: viewedAt });
    }
  });

  return { users, subscriptions, payments, activity };
}

await connectDB(env.MONGODB_URI);

try {
  await Promise.all([User.init(), Product.init(), Subscription.init(), Payment.init(), ActivityLog.init(), Category.init(), ProductSnapshot.init(), Ranking.init(), RefreshRun.init(), SavedProduct.init()]);

  const removed = await clearDemoData();
  console.info(`Removed previous demo data: ${removed.users} users, ${removed.products} products.`);

  if (!process.argv.includes('--clear')) {
    await Promise.all(
      CATEGORIES.map((name, index) =>
        Category.updateOne({ slug: slugify(name) }, { $setOnInsert: { name, slug: slugify(name), active: true, sortOrder: index + 1 } }, { upsert: true }),
      ),
    );

    // Products come from the demo data provider, exactly like the real 48-hour
    // refresh. Several back-dated runs give every product a price/rank history.
    for (let i = DEMO_REFRESHES - 1; i >= 0; i -= 1) {
      await refreshWhenFree(new Date(now - i * 2 * DAY));
      console.info(`Demo refresh ${DEMO_REFRESHES - i}/${DEMO_REFRESHES} done.`);
    }
    const products = await Product.find({ externalId: { $regex: `^${DEMO_PREFIX}` } }).select('_id').lean();
    // Demo users get an unusable random password: they exist only to fill the tables.
    const passwordHash = await bcrypt.hash(randomToken(), 10);
    const { users, subscriptions, payments, activity } = buildUsersAndBilling(passwordHash, products);

    // Raw driver inserts keep the back-dated createdAt values (Mongoose would overwrite them).
    await User.collection.insertMany(users);
    await Subscription.collection.insertMany(subscriptions);
    if (payments.length) await Payment.collection.insertMany(payments);
    await ActivityLog.collection.insertMany(activity);

    console.info(
      `Inserted demo data: ${CATEGORIES.length} categories, ${products.length} products (${DEMO_REFRESHES} refreshes), ${users.length} users, ` +
        `${subscriptions.length} subscriptions, ${payments.length} payments, ${activity.length} activity entries.`,
    );
  }
} finally {
  await disconnectDB();
}
