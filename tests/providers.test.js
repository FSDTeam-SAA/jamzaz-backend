// Real data providers, with fetch mocked: no network, no API credits.
import './helpers/env.js';

import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { env } from '../src/config/env.js';
import { blueCartProvider } from '../src/modules/catalog/providers/bluecart.js';
import { ebayProvider, pickTopLevelCategory, rankBySales } from '../src/modules/catalog/providers/ebay.js';
import { getProvider, resolveProviderPlan } from '../src/modules/catalog/providers/index.js';
import { rainforestProvider } from '../src/modules/catalog/providers/rainforest.js';

const realFetch = globalThis.fetch;
let calls;

/** routes: [[substring of the URL, JSON body or (url) => body, status?], …] */
function mockFetch(routes) {
  calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    const route = routes.find(([part]) => String(url).includes(part));
    if (!route) return new Response('{"message":"no mock"}', { status: 404 });
    const [, body, status = 200] = route;
    const data = typeof body === 'function' ? body(String(url)) : body;
    return new Response(JSON.stringify(data), { status });
  };
}

const saved = {};
beforeEach(() => {
  for (const key of ['EBAY_CLIENT_ID', 'EBAY_CLIENT_SECRET', 'EBAY_ENVIRONMENT', 'EBAY_CATEGORY_MAP', 'BLUECART_API_KEY', 'BLUECART_CATEGORY_MAP', 'RAINFOREST_API_KEY', 'RAINFOREST_CATEGORY_MAP']) {
    saved[key] = env[key];
  }
  Object.assign(env, {
    EBAY_CLIENT_ID: 'Test-App-PRD-123',
    EBAY_CLIENT_SECRET: 'PRD-secret',
    EBAY_ENVIRONMENT: undefined,
    EBAY_CATEGORY_MAP: '',
    BLUECART_API_KEY: 'bc-key',
    BLUECART_CATEGORY_MAP: '',
    RAINFOREST_API_KEY: 'rf-key',
    RAINFOREST_CATEGORY_MAP: '',
  });
});
afterEach(() => {
  globalThis.fetch = realFetch;
  Object.assign(env, saved);
});

const electronics = { name: 'Electronics', slug: 'electronics' };

describe('DATA_PROVIDER plan', () => {
  test('one name applies to every marketplace', () => {
    assert.deepEqual(resolveProviderPlan('demo'), { amazon: 'demo', ebay: 'demo', walmart: 'demo' });
    assert.equal(getProvider('demo').name, 'demo');
  });

  test('per-marketplace map; left-out marketplaces stay demo', () => {
    assert.deepEqual(resolveProviderPlan('ebay:ebay, walmart:bluecart'), { amazon: 'demo', ebay: 'ebay', walmart: 'bluecart' });
    assert.equal(getProvider('ebay:ebay,walmart:bluecart').name, 'amazon:demo, ebay:ebay, walmart:bluecart');
  });

  test('rejects a provider on the wrong marketplace, or unknown names', () => {
    assert.throws(() => resolveProviderPlan('amazon:bluecart'), /only serves walmart/);
    assert.throws(() => resolveProviderPlan('ebay:nope'), /Unknown DATA_PROVIDER/);
    assert.throws(() => resolveProviderPlan('shopify:demo'), /unknown marketplace/);
  });

  test('the routed provider sends each marketplace to its own provider', async () => {
    mockFetch([['api.bluecartapi.com/request', { search_results: [{ position: 1, product: { item_id: 'W1', title: 'Walmart thing' }, offers: { primary: { price: 5 } } }] }]]);
    const provider = getProvider('walmart:bluecart');
    const walmart = await provider.fetchList({ marketplace: 'walmart', category: electronics, limit: 10 });
    const amazon = await provider.fetchList({ marketplace: 'amazon', category: electronics, limit: 10 });
    assert.equal(walmart[0].externalId, 'W1');
    assert.ok(amazon[0].externalId.startsWith('DEMO-'));
  });
});

describe('BlueCart (Walmart)', () => {
  test('search sorted by best seller; sponsored items dropped and ranks closed up', async () => {
    mockFetch([[
      'api.bluecartapi.com/request',
      {
        request_info: { success: true },
        search_results: [
          { position: 2, product: { item_id: 'B', title: 'Second', main_image: 'https://i/b.jpg', rating: 4.5, ratings_total: 120 }, offers: { primary: { price: 19.99, currency_symbol: '$' } } },
          { position: 1, product: { item_id: 'A', title: 'Sponsored', sponsored: true }, offers: { primary: { price: 1 } } },
          { position: 3, product: { item_id: 'C', title: 'Third', main_image: 'http://insecure' }, offers: { primary: { price: '7.50' } } },
        ],
      },
    ]]);
    const items = await blueCartProvider.fetchList({ marketplace: 'walmart', category: electronics, limit: 10 });

    const query = new URL(calls[0].url).searchParams;
    assert.equal(query.get('type'), 'search');
    assert.equal(query.get('search_term'), 'Electronics');
    assert.equal(query.get('sort_by'), 'best_seller');
    assert.deepEqual(items.map((i) => [i.externalId, i.rank]), [['B', 1], ['C', 2]]);
    assert.deepEqual(items[0], { externalId: 'B', title: 'Second', image: 'https://i/b.jpg', link: undefined, price: 19.99, currency: 'USD', rank: 1, rating: 4.5, reviewCount: 120 });
    assert.equal(items[1].price, 7.5);
    assert.equal(items[1].image, undefined, 'non-https images are dropped');
  });

  test('uses type=category when the category is mapped', async () => {
    env.BLUECART_CATEGORY_MAP = 'electronics:3944';
    mockFetch([['api.bluecartapi.com/request', { category_results: [] }]]);
    await blueCartProvider.fetchList({ marketplace: 'walmart', category: electronics, limit: 10 });
    const query = new URL(calls[0].url).searchParams;
    assert.equal(query.get('type'), 'category');
    assert.equal(query.get('category_id'), '3944');
  });

  test('an invalid key gives a readable error without the key in it', async () => {
    mockFetch([['api.bluecartapi.com', { request_info: { success: false, message: 'Supplied api_key is not valid' } }, 401]]);
    await assert.rejects(
      blueCartProvider.fetchList({ marketplace: 'walmart', category: electronics, limit: 10 }),
      (error) => error.message.includes('not valid') && !error.message.includes('bc-key'),
    );
  });
});

describe('Rainforest (Amazon)', () => {
  test('finds the category by name once, then reads the best sellers', async () => {
    mockFetch([
      ['/categories', { categories: [{ id: 'bestsellers_other', name: 'Electronic Cigarettes' }, { id: 'bestsellers_electronics', name: 'Electronics', is_root: true }] }],
      ['/request', {
        request_info: { success: true },
        bestsellers: [
          { rank: 2, asin: 'B0002', title: 'Two', price: { value: 9.99, currency: 'GBP' }, rating: 4.1, ratings_total: 50, image: 'https://img/2.jpg' },
          { rank: 1, asin: 'B0001', title: 'One', price_lower: { value: 5, currency: 'GBP' } },
        ],
      }],
    ]);
    const category = { name: 'Electronics', slug: 'electronics-rf-test' };
    const items = await rainforestProvider.fetchList({ marketplace: 'amazon', category, limit: 10 });
    assert.deepEqual(items.map((i) => [i.externalId, i.rank, i.price]), [['B0001', 1, 5], ['B0002', 2, 9.99]]);
    assert.equal(new URL(calls[1].url).searchParams.get('category_id'), 'bestsellers_electronics');
    assert.equal(new URL(calls[1].url).searchParams.get('amazon_domain'), 'amazon.co.uk');

    await rainforestProvider.fetchList({ marketplace: 'amazon', category, limit: 10 });
    assert.equal(calls.filter((c) => c.url.includes('/categories')).length, 1, 'category lookup is cached');
  });
});

describe('eBay', () => {
  test('ranks listings by units sold, read from each listing', async () => {
    env.EBAY_CATEGORY_MAP = 'electronics:293';
    mockFetch([
      ['/identity/v1/oauth2/token', { access_token: 'tok', expires_in: 7200 }],
      ['/item_summary/search', {
        itemSummaries: [
          { itemId: 'v1|1|0', legacyItemId: '1', title: 'Few sold', price: { value: '10.00', currency: 'GBP' }, itemWebUrl: 'https://ebay/1' },
          { itemId: 'v1|2|0', legacyItemId: '2', title: 'Many sold', price: { value: '20.00', currency: 'GBP' }, image: { imageUrl: 'https://img/2' } },
          { itemId: 'v1|3|0', legacyItemId: '3', title: 'Detail failed', price: { value: '5.00', currency: 'GBP' } },
        ],
      }],
      ['/item/v1%7C1%7C0', { estimatedAvailabilities: [{ estimatedSoldQuantity: 3 }] }],
      ['/item/v1%7C2%7C0', { estimatedAvailabilities: [{ estimatedSoldQuantity: 250 }], primaryProductReviewRating: { averageRating: '4.6', reviewCount: 88 } }],
      ['/item/v1%7C3%7C0', { errors: [{ message: 'gone' }] }, 404],
    ]);
    const items = await ebayProvider.fetchList({ marketplace: 'ebay', category: electronics, limit: 10 });

    assert.deepEqual(items.map((i) => [i.externalId, i.rank, i.estSales]), [['2', 1, 250], ['1', 2, 3], ['3', 3, undefined]]);
    assert.equal(items[0].rating, 4.6);
    assert.equal(items[0].reviewCount, 88);
    assert.equal(items[0].price, 20);

    const token = calls.find((c) => c.url.includes('oauth2/token'));
    assert.ok(token.url.startsWith('https://api.ebay.com/'), 'non-SBX App ID uses production');
    const search = calls.find((c) => c.url.includes('item_summary/search'));
    assert.equal(new URL(search.url).searchParams.get('category_ids'), '293');
    assert.equal(search.options.headers['X-EBAY-C-MARKETPLACE-ID'], 'EBAY_GB');
  });

  test('top-level category is picked from Taxonomy suggestions by vote', () => {
    const suggestion = (leaf, top) => ({
      category: { categoryId: leaf, categoryName: 'leaf' },
      categoryTreeNodeLevel: 3,
      categoryTreeNodeAncestors: [{ categoryId: 'mid', categoryTreeNodeLevel: 2 }, { categoryId: top, categoryTreeNodeLevel: 1 }],
    });
    assert.equal(pickTopLevelCategory([suggestion('a', '293'), suggestion('b', '58058'), suggestion('c', '58058')]), '58058');
    assert.equal(pickTopLevelCategory([]), null);
  });

  test('listings without a sold count keep eBay order, after counted ones', () => {
    const ranked = rankBySales([{ id: 'x' }, { id: 'y', estSales: 1 }, { id: 'z' }]);
    assert.deepEqual(ranked.map((r) => [r.id, r.rank]), [['y', 1], ['x', 2], ['z', 3]]);
  });
});
