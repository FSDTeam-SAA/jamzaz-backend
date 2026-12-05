import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';

import request from 'supertest';

import { createUser, resetDatabase, startTestServer, stopTestServer } from './helpers/setup.js';
import { ActivityLog } from '../src/models/ActivityLog.js';
import { Category } from '../src/models/Category.js';
import { Payment } from '../src/models/Payment.js';
import { Product } from '../src/models/Product.js';
import { Subscription } from '../src/models/Subscription.js';

let app;

before(async () => {
  app = await startTestServer();
});
after(stopTestServer);
beforeEach(resetDatabase);

async function loginAs(email, role) {
  await createUser({ email, role });
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ email, password: 'Password123!' });
  assert.equal(res.status, 200);
  return agent;
}

describe('admin access control', () => {
  test('anonymous → 401, normal user → 403, admin → 200', async () => {
    assert.equal((await request(app).get('/api/admin/stats')).status, 401);

    const user = await loginAs('user@example.com', 'user');
    assert.equal((await user.get('/api/admin/stats')).status, 403);

    const admin = await loginAs('admin@example.com', 'admin');
    assert.equal((await admin.get('/api/admin/stats')).status, 200);
  });
});

describe('admin data', () => {
  test('stats and charts reflect payments, products and clicks', async () => {
    const admin = await loginAs('admin@example.com', 'admin');
    const customer = await createUser({ email: 'customer@example.com' });
    const product = await Product.create({ marketplace: 'amazon', externalId: 'B000TEST', title: 'Test Lamp', category: 'Home' });

    await Payment.create([
      { user: customer._id, amount: 999, paidAt: new Date() },
      { user: customer._id, amount: 1499, paidAt: new Date() },
    ]);
    await ActivityLog.create({ user: customer._id, action: 'view_product', product: product._id });

    const stats = await admin.get('/api/admin/stats');
    assert.equal(stats.body.data.revenue.total, 24.98);
    assert.equal(stats.body.data.revenue.currency, 'GBP');
    assert.equal(stats.body.data.products.total, 1);
    assert.equal(stats.body.data.clicks.total, 1);
    assert.equal(stats.body.data.revenue.sparkline.length, 8);

    for (const range of ['daily', 'weekly', 'monthly', 'yearly']) {
      const trend = await admin.get(`/api/admin/revenue-trend?range=${range}`);
      assert.equal(trend.status, 200);
      assert.equal(trend.body.data.points.at(-1).value, 24.98, `range ${range}`);
    }
    assert.equal((await admin.get('/api/admin/revenue-trend?range=hourly')).status, 400);

    const chart = await admin.get('/api/admin/users-chart?months=6');
    assert.equal(chart.body.data.points.length, 6);
    assert.equal(chart.body.data.points.at(-1).count, 1); // customer (admins are not counted)
  });

  test('users list: search, usage, plan; ban revokes access', async () => {
    const admin = await loginAs('admin@example.com', 'admin');
    const sarah = await createUser({ email: 'sarah@example.com', firstName: 'Sarah', lastName: 'Mitchell' });
    await createUser({ email: 'john@example.com', firstName: 'John', lastName: 'Carter' });
    await Subscription.create({ user: sarah._id, plan: 'basic_addon', status: 'active', startDate: new Date() });
    await ActivityLog.insertMany(Array.from({ length: 12 }, () => ({ user: sarah._id, action: 'view_product' })));

    const list = await admin.get('/api/admin/users?search=sarah mitch');
    assert.equal(list.body.pagination.total, 1);
    const row = list.body.data[0];
    assert.equal(row.name, 'Sarah Mitchell');
    assert.equal(row.planLabel, 'Basic + Add-on');
    assert.equal(row.usage, 'medium');

    // Sarah logs in, then gets banned: her existing session stops working.
    const sarahAgent = request.agent(app);
    await sarahAgent.post('/api/auth/login').send({ email: 'sarah@example.com', password: 'Password123!' });
    assert.equal((await sarahAgent.get('/api/auth/me')).status, 200);

    const ban = await admin.patch(`/api/admin/users/${sarah._id}/ban`);
    assert.equal(ban.body.data.status, 'suspended');
    assert.equal((await sarahAgent.get('/api/auth/me')).status, 403);
    assert.equal((await sarahAgent.post('/api/auth/refresh')).status, 401);

    const suspended = await admin.get('/api/admin/users?status=suspended');
    assert.equal(suspended.body.pagination.total, 1);

    const unban = await admin.patch(`/api/admin/users/${sarah._id}/unban`);
    assert.equal(unban.body.data.status, 'active');

    const activity = await admin.get('/api/admin/recent-activity');
    assert.deepEqual(
      activity.body.data.map((item) => item.title),
      ['User Unbanned', 'User Banned'],
    );
  });

  test('admins cannot be banned; bad ids are rejected', async () => {
    const admin = await loginAs('admin@example.com', 'admin');
    const other = await createUser({ email: 'admin2@example.com', role: 'admin' });
    assert.equal((await admin.patch(`/api/admin/users/${other._id}/ban`)).status, 403);
    assert.equal((await admin.patch('/api/admin/users/not-an-id/ban')).status, 400);
  });

  test('product edits are stored as overrides and validated against categories', async () => {
    const admin = await loginAs('admin@example.com', 'admin');
    await Category.create([{ name: 'Tech' }, { name: 'Kitchen' }]);
    const product = await Product.create({ marketplace: 'ebay', externalId: '123', title: 'Phone Mount', category: 'Tech' });

    const bad = await admin.patch(`/api/admin/products/${product._id}`).send({ name: 'Magnetic Phone Mount', category: 'Nope' });
    assert.equal(bad.status, 400);
    assert.ok(bad.body.errors.category);

    const ok = await admin.patch(`/api/admin/products/${product._id}`).send({ name: 'Magnetic Phone Mount', category: 'Kitchen' });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.name, 'Magnetic Phone Mount');
    assert.equal(ok.body.data.platform, 'eBay');

    const stored = await Product.findById(product._id).lean();
    assert.equal(stored.title, 'Phone Mount'); // marketplace data untouched
    assert.equal(stored.adminOverrides.title, 'Magnetic Phone Mount');

    const list = await admin.get('/api/admin/products?search=magnetic');
    assert.equal(list.body.data[0].category, 'Kitchen');

    const categories = await admin.get('/api/admin/categories');
    assert.deepEqual(categories.body.data.map((c) => c.name), ['Kitchen', 'Tech']);
  });

  test('subscriptions list filters by plan, status and user search', async () => {
    const admin = await loginAs('admin@example.com', 'admin');
    const sarah = await createUser({ email: 'sarah@example.com', firstName: 'Sarah' });
    const john = await createUser({ email: 'john@example.com', firstName: 'John' });
    await Subscription.create([
      { user: sarah._id, plan: 'basic', status: 'active', startDate: new Date() },
      { user: john._id, plan: 'basic_addon', status: 'cancelled', startDate: new Date() },
    ]);

    assert.equal((await admin.get('/api/admin/subscriptions')).body.pagination.total, 2);
    assert.equal((await admin.get('/api/admin/subscriptions?plan=basic')).body.data[0].email, 'sarah@example.com');
    assert.equal((await admin.get('/api/admin/subscriptions?status=cancelled')).body.data[0].name, 'John User');
    assert.equal((await admin.get('/api/admin/subscriptions?search=john')).body.pagination.total, 1);
    assert.equal((await admin.get('/api/admin/subscriptions?status=paused')).status, 400);
  });
});
