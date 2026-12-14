/**
 * eBay best sellers from the eBay Browse API (application token, no user login).
 *
 *   EBAY_CLIENT_ID       App ID (Client ID) from developer.ebay.com → Application Keys
 *   EBAY_CLIENT_SECRET   Cert ID (Client Secret)
 *   EBAY_ENVIRONMENT     production | sandbox (default: sandbox if the App ID contains "-SBX-")
 *   EBAY_MARKETPLACE_ID  default EBAY_GB
 *   EBAY_CATEGORY_MAP    optional "our-slug:ebay-category-id,…"
 *
 * eBay has no public "best sellers" list. So for each category we take the
 * top fixed-price listings, read each listing's estimatedSoldQuantity (getItem)
 * and rank by it. Without a map entry, the eBay category is found by name with
 * the Taxonomy API (once per server start, cached).
 *
 * Calls per refresh ≈ categories × (1 search + EBAY_CANDIDATES item reads),
 * well inside the Browse API's default daily limit.
 */
import { env } from '../../../config/env.js';
import { httpsUrl, mapLimit, parseMap, ProviderError, requestJson, toNumber } from './http.js';

const LABEL = 'eBay';
const SCOPE = 'https://api.ebay.com/oauth/api_scope';
// How many listings per category we read in detail to rank by sales.
export const EBAY_CANDIDATES = 40;
const CONCURRENCY = 4;

let token = null; // { value, expiresAt }
const categoryCache = new Map();
let treeId = null;

function credentials() {
  if (!env.EBAY_CLIENT_ID || !env.EBAY_CLIENT_SECRET) {
    throw new ProviderError(`${LABEL}: EBAY_CLIENT_ID and EBAY_CLIENT_SECRET must be set`);
  }
  return { id: env.EBAY_CLIENT_ID, secret: env.EBAY_CLIENT_SECRET };
}

export function isSandbox() {
  if (env.EBAY_ENVIRONMENT) return env.EBAY_ENVIRONMENT === 'sandbox';
  return /-SBX-/i.test(env.EBAY_CLIENT_ID ?? '');
}

function apiBase() {
  return isSandbox() ? 'https://api.sandbox.ebay.com' : 'https://api.ebay.com';
}

async function accessToken() {
  if (token && token.expiresAt > Date.now() + 60_000) return token.value;
  const { id, secret } = credentials();
  const data = await requestJson(`${LABEL} login`, `${apiBase()}/identity/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ grant_type: 'client_credentials', scope: SCOPE }).toString(),
  });
  if (!data.access_token) throw new ProviderError(`${LABEL} login: no access token returned`);
  token = { value: data.access_token, expiresAt: Date.now() + (toNumber(data.expires_in) ?? 7200) * 1000 };
  return token.value;
}

async function ebayGet(label, path, params = {}) {
  const query = new URLSearchParams(params).toString();
  const headers = {
    Authorization: `Bearer ${await accessToken()}`,
    'X-EBAY-C-MARKETPLACE-ID': env.EBAY_MARKETPLACE_ID,
  };
  try {
    return await requestJson(label, `${apiBase()}${path}${query ? `?${query}` : ''}`, { headers });
  } catch (error) {
    if (error.status === 401) token = null; // expired or revoked: log in again next time
    throw error;
  }
}

async function categoryTreeId() {
  if (treeId) return treeId;
  const data = await ebayGet(`${LABEL} taxonomy`, '/commerce/taxonomy/v1/get_default_category_tree_id', {
    marketplace_id: env.EBAY_MARKETPLACE_ID,
  });
  treeId = data.categoryTreeId;
  return treeId;
}

/** Our category name → the top-level eBay category it most likely belongs to. */
async function resolveCategoryId(category) {
  const mapped = parseMap(env.EBAY_CATEGORY_MAP)[category.slug];
  if (mapped) return mapped;
  if (categoryCache.has(category.slug)) return categoryCache.get(category.slug);

  let found = null;
  try {
    const tree = await categoryTreeId();
    const data = await ebayGet(`${LABEL} taxonomy`, `/commerce/taxonomy/v1/category_tree/${tree}/get_category_suggestions`, {
      q: category.name,
    });
    found = pickTopLevelCategory(data.categorySuggestions);
  } catch {
    // Taxonomy not available (e.g. sandbox): fall back to a keyword search.
  }
  categoryCache.set(category.slug, found);
  return found;
}

/** Most common level-1 category among the suggestions (ties: earliest suggestion wins). */
export function pickTopLevelCategory(suggestions) {
  const votes = new Map();
  for (const suggestion of Array.isArray(suggestions) ? suggestions : []) {
    const chain = [
      { ...suggestion.category, categoryTreeNodeLevel: suggestion.categoryTreeNodeLevel },
      ...(suggestion.categoryTreeNodeAncestors ?? []),
    ];
    const top = chain.find((node) => Number(node?.categoryTreeNodeLevel) === 1);
    if (top?.categoryId) votes.set(top.categoryId, (votes.get(top.categoryId) ?? 0) + 1);
  }
  let best = null;
  for (const [id, count] of votes) if (!best || count > best.count) best = { id, count };
  return best ? String(best.id) : null;
}

function soldQuantity(item) {
  const list = Array.isArray(item?.estimatedAvailabilities) ? item.estimatedAvailabilities : [];
  const values = list.map((entry) => toNumber(entry.estimatedSoldQuantity)).filter((n) => n != null);
  return values.length ? values.reduce((sum, n) => sum + n, 0) : undefined;
}

export function mapEbayItem(summary, detail) {
  const source = detail ?? summary;
  const price = source.price ?? summary.price;
  const review = detail?.primaryProductReviewRating;
  return {
    externalId: summary.legacyItemId ? String(summary.legacyItemId) : summary.itemId,
    title: source.title ?? summary.title,
    image: httpsUrl(source.image?.imageUrl ?? summary.image?.imageUrl),
    link: httpsUrl(summary.itemWebUrl ?? detail?.itemWebUrl),
    price: toNumber(price?.value),
    currency: price?.currency,
    rating: toNumber(review?.averageRating),
    reviewCount: toNumber(review?.reviewCount),
    // Units sold on this listing so far: the best sales signal eBay gives.
    estSales: soldQuantity(detail),
  };
}

/** Highest sold quantity first; listings without a number keep eBay's order, after the rest. */
export function rankBySales(items) {
  return items
    .map((item, order) => ({ item, order }))
    .sort((a, b) => (b.item.estSales ?? -1) - (a.item.estSales ?? -1) || a.order - b.order)
    .map(({ item }, index) => ({ ...item, rank: index + 1 }));
}

export const ebayProvider = {
  name: 'ebay',
  marketplaces: ['ebay'],

  async fetchList({ category, limit }) {
    const categoryId = await resolveCategoryId(category);
    const params = {
      limit: String(Math.max(limit, EBAY_CANDIDATES)),
      filter: 'buyingOptions:{FIXED_PRICE}',
    };
    if (categoryId) params.category_ids = categoryId;
    else params.q = category.name;

    const search = await ebayGet(`${LABEL} search`, '/buy/browse/v1/item_summary/search', params);
    const summaries = (Array.isArray(search.itemSummaries) ? search.itemSummaries : []).slice(0, EBAY_CANDIDATES);
    if (summaries.length === 0) return [];

    let unauthorized = 0;
    const details = await mapLimit(summaries, CONCURRENCY, async (summary) => {
      try {
        return await ebayGet(`${LABEL} item`, `/buy/browse/v1/item/${encodeURIComponent(summary.itemId)}`);
      } catch (error) {
        if (error.status === 401 || error.status === 403) unauthorized += 1;
        return null; // one missing listing should not fail the whole list
      }
    });
    if (unauthorized === summaries.length) {
      throw new ProviderError(`${LABEL}: not allowed to read listing details (check the keyset and its API access)`);
    }

    const items = summaries.map((summary, i) => mapEbayItem(summary, details[i])).filter((item) => item.externalId && item.title);
    return rankBySales(items).slice(0, limit);
  },

  /** Login only, for the check script: proves the keys work. */
  async account() {
    await accessToken();
    return { environment: isSandbox() ? 'sandbox' : 'production', marketplace: env.EBAY_MARKETPLACE_ID };
  },
};
