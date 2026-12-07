import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';

import request from 'supertest';

import { createUser, lastOtpFor, resetDatabase, startTestServer, stopTestServer } from './helpers/setup.js';
import { TOP_N } from '../src/config/constants.js';
import { Category } from '../src/models/Category.js';
import { Payment } from '../src/models/Payment.js';
import { Ranking } from '../src/models/Ranking.js';
import { RefreshRun } from '../src/models/RefreshRun.js';
import { Subscription } from '../src/models/Subscription.js';
import { runRefresh } from '../src/modules/catalog/refresh.service.js';

let app;
const DAY = 24 * 60 * 60 * 1000;

before(async () => {
  app = await startTestServer();
});
after(stopTestServer);
beforeEach(async () => {
  await resetDatabase();
  await Category.create([
    { name: 'Electronics', sortOrder: 1 },
    { name: 'Home & Kitchen', sortOrder: 2 },
  ]);
});

async function agentFor(email, { role = 'user', subscription } = {}) {
  const user = await createUser({ email, role });
  if (subscription) await Subscription.create({ user: user._id, startDate: new Date(), ...subscription });
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ email, password: 'Password123!' });
  assert.equal(res.status, 200);
  return { agent, user };
}

describe('48-hour refresh', () => {
  test('builds category and overall Top 10 lists for every marketplace', async () => {
    const run = await runRefresh({ trigger: 'script', providerName: 'demo' });
    assert.equal(run.status, 'success');

    const lists = await Ranking.find().lean();
    // 3 marketplaces × (2 categories + overall)
    assert.equal(lists.length, 9);
    for (const list of lists) assert.equal(list.items.length, TOP_N);
  });

  test('only one refresh at a time', async () => {
    await RefreshRun.create({ trigger: 'manual', startedAt: new Date(), status: 'running' });
    await assert.rejects(runRefresh({ trigger: 'script', providerName: 'demo' }), (error) => error.code === 'REFRESH_RUNNING');
  });

  test('skips inactive categories', async () => {
    await Category.updateOne({ name: 'Home & Kitchen' }, { active: false });
    await runRefresh({ trigger: 'script', providerName: 'demo' });
    assert.equal(await Ranking.countDocuments({ category: 'home-and-kitchen' }), 0);
  });
});

describe('catalog access', () => {
  beforeEach(() => runRefresh({ trigger: 'script', providerName: 'demo' }));

  test('trial user sees overview, lists and categories', async () => {
    const { agent } = await agentFor('trial@example.com', {
      subscription: { plan: 'basic_addon', status: 'trialing', trialEndsAt: new Date(Date.now() + DAY) },
    });
    const overview = await agent.get('/api/catalog/overview');
    assert.equal(overview.status, 200);
    assert.equal(overview.body.data.marketplaces.length, 3);
    assert.equal(overview.body.data.topOne.length, 3);

    const cat = await agent.get('/api/catalog/top?marketplace=amazon&category=electronics');
    assert.equal(cat.status, 200);
    assert.equal(cat.body.data.items.length, TOP_N);
    assert.ok(cat.body.data.items[0].history.length >= 1);
  });

  test('expired trial is locked (hard paywall), meta still visible', async () => {
    const { agent } = await agentFor('expired@example.com', {
      subscription: { plan: 'basic_addon', status: 'trialing', trialEndsAt: new Date(Date.now() - DAY) },
    });
    const res = await agent.get('/api/catalog/top?marketplace=amazon');
    assert.equal(res.status, 403);
    assert.equal(res.body.code, 'SUBSCRIPTION_REQUIRED');
    assert.equal((await agent.get('/api/catalog/meta')).status, 200);
  });

  test('Basic plan: overall yes, categories need the add-on', async () => {
    const { agent } = await agentFor('basic@example.com', { subscription: { plan: 'basic', status: 'active' } });
    assert.equal((await agent.get('/api/catalog/top?marketplace=ebay')).status, 200);
    const res = await agent.get('/api/catalog/top?marketplace=ebay&category=electronics');
    assert.equal(res.status, 403);
    assert.equal(res.body.code, 'PLAN_UPGRADE_REQUIRED');
  });

  test('save, list and remove a product', async () => {
    const { agent } = await agentFor('saver@example.com', { subscription: { plan: 'basic', status: 'active' } });
    const top = await agent.get('/api/catalog/top?marketplace=walmart');
    const productId = top.body.data.items[0].id;

    assert.equal((await agent.post('/api/users/me/saved').send({ productId })).status, 200);
    const saved = await agent.get('/api/users/me/saved');
    assert.equal(saved.body.data.length, 1);
    assert.equal(saved.body.data[0].id, productId);

    assert.equal((await agent.delete(`/api/users/me/saved/${productId}`)).status, 200);
    assert.equal((await agent.get('/api/users/me/saved')).body.data.length, 0);
  });
});

describe('trial starts on email verification', () => {
  test('signup → verify → 3-day trial', async () => {
    const email = 'new@example.com';
    await request(app).post('/api/auth/signup').send({ firstName: 'New', lastName: 'User', email, password: 'Password123!', confirmPassword: 'Password123!' });
    const agent = request.agent(app);
    const res = await agent.post('/api/auth/verify-otp').send({ email, otp: lastOtpFor(email), purpose: 'verify' });
    assert.equal(res.status, 200);

    const access = await agent.get('/api/billing/access');
    assert.equal(access.body.data.access.state, 'trial');
    assert.equal(access.body.data.access.daysLeft, 3);
  });
});

describe('admin refresh + categories', () => {
  test('status, manual start and category toggle', async () => {
    const { agent } = await agentFor('admin@example.com', { role: 'admin' });
    const status = await agent.get('/api/admin/refresh');
    assert.equal(status.status, 200);
    assert.equal(status.body.data.isDemoData, true);

    assert.equal((await agent.post('/api/admin/refresh')).status, 202);

    const cats = await agent.get('/api/admin/categories');
    const electronics = cats.body.data.find((c) => c.slug === 'electronics');
    const patched = await agent.patch(`/api/admin/categories/${electronics.id}`).send({ active: false });
    assert.equal(patched.body.data.active, false);

    const created = await agent.post('/api/admin/categories').send({ name: 'Pet Supplies' });
    assert.equal(created.status, 201);
    assert.equal(created.body.data.slug, 'pet-supplies');
  });
});

describe('stripe webhook', () => {
  function signed(event) {
    const body = JSON.stringify(event);
    const t = Math.floor(Date.now() / 1000);
    const v1 = crypto.createHmac('sha256', 'whsec_test').update(`${t}.${body}`).digest('hex');
    return { body, header: `t=${t},v1=${v1}` };
  }
  const post = ({ body, header }) =>
    request(app).post('/api/billing/stripe/webhook').set('Content-Type', 'application/json').set('Stripe-Signature', header).send(body);

  test('checkout → active subscription; invoice → payment (once)', async () => {
    const user = await createUser({ email: 'payer@example.com' });

    const checkout = signed({
      type: 'checkout.session.completed',
      data: { object: { client_reference_id: String(user._id), customer: 'cus_1', subscription: 'sub_1', mode: 'subscription' } },
    });
    assert.equal((await post(checkout)).status, 200);

    const sub = await Subscription.findOne({ user: user._id }).lean();
    assert.equal(sub.status, 'active');
    assert.equal(sub.stripeSubscriptionId, 'sub_1');

    const invoice = signed({ type: 'invoice.paid', data: { object: { id: 'in_1', subscription: 'sub_1', customer: 'cus_1', amount_paid: 999, currency: 'gbp', created: 1764900000 } } });
    await post(invoice);
    await post(invoice);
    assert.equal(await Payment.countDocuments({ stripeInvoiceId: 'in_1' }), 1);
  });

  test('bad signature → 400', async () => {
    const res = await request(app).post('/api/billing/stripe/webhook').set('Content-Type', 'application/json').set('Stripe-Signature', 't=1,v1=abc').send('{}');
    assert.equal(res.status, 400);
  });
});
