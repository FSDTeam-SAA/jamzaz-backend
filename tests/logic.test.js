// Pure logic: no database needed. Run alone with `npm run test:logic`.
import './helpers/env.js';

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, test } from 'node:test';

import { describeAccess } from '../src/modules/billing/access.service.js';
import { parsePriceMap, verifyStripeSignature } from '../src/modules/billing/stripe.webhook.js';
import { demoProvider } from '../src/modules/catalog/providers/demo.js';
import { computeTrendScore } from '../src/modules/catalog/trendScore.js';
import { slugify } from '../src/models/Category.js';

const DAY = 24 * 60 * 60 * 1000;

describe('trend score', () => {
  test('stays between 0 and 100', () => {
    for (const rank of [1, 5, 10, 50]) {
      const score = computeTrendScore({ rank, rating: 5, reviewCount: 100, estSales: 10 }, null, { maxEstSales: 10 });
      assert.ok(score >= 0 && score <= 100, `rank ${rank} → ${score}`);
    }
  });

  test('rank 1 beats rank 10, all else equal', () => {
    const a = computeTrendScore({ rank: 1, rating: 4.5 }, null);
    const b = computeTrendScore({ rank: 10, rating: 4.5 }, null);
    assert.ok(a > b);
  });

  test('climbing the list and gaining reviews raises the score', () => {
    const current = { rank: 3, rating: 4.5, reviewCount: 1200 };
    const rising = computeTrendScore(current, { rank: 8, reviewCount: 900 });
    const falling = computeTrendScore(current, { rank: 1, reviewCount: 1200 });
    assert.ok(rising > falling);
  });
});

describe('demo provider', () => {
  const category = { name: 'Electronics', slug: 'electronics' };

  test('returns ranked, complete products', async () => {
    const items = await demoProvider.fetchList({ marketplace: 'amazon', category, limit: 10 });
    assert.equal(items.length, 10);
    items.forEach((item, i) => {
      assert.equal(item.rank, i + 1);
      assert.match(item.externalId, /^DEMO-/);
      assert.ok(item.title && item.price > 0);
    });
  });

  test('is stable inside a 48h window and changes between windows', async () => {
    const now = Date.UTC(2026, 11, 5);
    const a = await demoProvider.fetchList({ marketplace: 'ebay', category, limit: 5, now });
    const b = await demoProvider.fetchList({ marketplace: 'ebay', category, limit: 5, now: now + 60 * 1000 });
    const c = await demoProvider.fetchList({ marketplace: 'ebay', category, limit: 5, now: now + 3 * DAY });
    assert.deepEqual(a, b);
    assert.notDeepEqual(a, c);
  });

  test('Walmart prices are in USD', async () => {
    const [item] = await demoProvider.fetchList({ marketplace: 'walmart', category, limit: 1 });
    assert.equal(item.currency, 'USD');
  });
});

describe('access (trial + hard paywall)', () => {
  const user = { role: 'user' };
  const now = new Date('2026-12-05T12:00:00Z');

  test('no subscription → locked', () => {
    const access = describeAccess(user, null, now);
    assert.equal(access.state, 'expired');
    assert.equal(access.hasAccess, false);
  });

  test('trial: full access with days left, then locked', () => {
    const trial = { plan: 'basic_addon', status: 'trialing', trialEndsAt: new Date(now.getTime() + 2.5 * DAY) };
    const during = describeAccess(user, trial, now);
    assert.equal(during.state, 'trial');
    assert.equal(during.hasAccess, true);
    assert.equal(during.categoryAccess, true);
    assert.equal(during.daysLeft, 3);

    const after = describeAccess(user, trial, new Date(now.getTime() + 3 * DAY));
    assert.equal(after.state, 'expired');
    assert.equal(after.hasAccess, false);
  });

  test('Basic has no categories; Add-on has', () => {
    assert.equal(describeAccess(user, { plan: 'basic', status: 'active' }, now).categoryAccess, false);
    assert.equal(describeAccess(user, { plan: 'basic_addon', status: 'active' }, now).categoryAccess, true);
  });

  test('cancelled keeps access until the paid period ends', () => {
    const sub = { plan: 'basic', status: 'cancelled', endDate: new Date(now.getTime() + 5 * DAY) };
    assert.equal(describeAccess(user, sub, now).state, 'ending');
    assert.equal(describeAccess(user, sub, new Date(now.getTime() + 6 * DAY)).hasAccess, false);
  });

  test('admins always have access', () => {
    assert.equal(describeAccess({ role: 'admin' }, null, now).hasAccess, true);
  });
});

describe('stripe webhook helpers', () => {
  const secret = 'whsec_test_secret';
  const body = JSON.stringify({ id: 'evt_1', type: 'invoice.paid' });

  function sign(payload, t) {
    const v1 = crypto.createHmac('sha256', secret).update(`${t}.${payload}`).digest('hex');
    return `t=${t},v1=${v1}`;
  }

  test('accepts a valid signature', () => {
    const t = Math.floor(Date.now() / 1000);
    assert.equal(verifyStripeSignature(body, sign(body, t), secret, t), true);
  });

  test('rejects a tampered body, wrong secret or old timestamp', () => {
    const t = Math.floor(Date.now() / 1000);
    assert.equal(verifyStripeSignature(body + ' ', sign(body, t), secret, t), false);
    assert.equal(verifyStripeSignature(body, sign(body, t), 'whsec_other', t), false);
    assert.equal(verifyStripeSignature(body, sign(body, t - 3600), secret, t), false);
    assert.equal(verifyStripeSignature(body, undefined, secret, t), false);
  });

  test('parses the price map and ignores bad entries', () => {
    const map = parsePriceMap('price_a:basic:monthly, price_b:basic_addon:annual, price_c:gold:monthly');
    assert.deepEqual(map.get('price_a'), { plan: 'basic', billingCycle: 'monthly' });
    assert.deepEqual(map.get('price_b'), { plan: 'basic_addon', billingCycle: 'annual' });
    assert.equal(map.has('price_c'), false);
  });
});

test('category slugs', () => {
  assert.equal(slugify('Home & Kitchen'), 'home-and-kitchen');
  assert.equal(slugify('  Toys & Games '), 'toys-and-games');
});
