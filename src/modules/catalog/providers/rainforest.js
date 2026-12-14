/**
 * Amazon best sellers from Rainforest API (Traject Data).
 * Docs: https://docs.trajectdata.com/rainforestapi
 *
 *   RAINFOREST_API_KEY        required
 *   RAINFOREST_AMAZON_DOMAIN  default amazon.co.uk
 *   RAINFOREST_CATEGORY_MAP   optional "our-slug:rainforest-category-id,…"
 *
 * Without a map entry, the category is looked up by name in the Rainforest
 * Categories API (type=bestsellers) once per server start and cached.
 */
import { env } from '../../../config/env.js';
import { httpsUrl, parseMap, ProviderError, requestJson, toNumber } from './http.js';

const BASE = 'https://api.rainforestapi.com';
const LABEL = 'Rainforest (Amazon)';

const categoryCache = new Map();

function apiKey() {
  if (!env.RAINFOREST_API_KEY) throw new ProviderError(`${LABEL}: RAINFOREST_API_KEY is not set`);
  return env.RAINFOREST_API_KEY;
}

function url(path, params) {
  const query = new URLSearchParams({ api_key: apiKey(), ...params });
  return `${BASE}${path}?${query}`;
}

/** Search terms tried in order: "Home & Kitchen" → "Home & Kitchen", "Home". */
function searchTerms(name) {
  const terms = [name.trim()];
  const first = name.split(/&|,| and /i)[0].trim();
  if (first && first !== terms[0]) terms.push(first);
  return terms;
}

async function resolveCategoryId(category) {
  const mapped = parseMap(env.RAINFOREST_CATEGORY_MAP)[category.slug];
  if (mapped) return mapped;
  if (categoryCache.has(category.slug)) return categoryCache.get(category.slug);

  for (const term of searchTerms(category.name)) {
    const data = await requestJson(
      `${LABEL} categories`,
      url('/categories', { domain: env.RAINFOREST_AMAZON_DOMAIN, type: 'bestsellers', search_term: term }),
    );
    const list = Array.isArray(data.categories) ? data.categories : [];
    const wanted = term.toLowerCase();
    const match =
      list.find((c) => String(c.name).toLowerCase() === wanted) ??
      list.find((c) => c.is_root) ??
      list[0];
    if (match?.id) {
      categoryCache.set(category.slug, String(match.id));
      return String(match.id);
    }
  }
  throw new ProviderError(
    `${LABEL}: no best-seller category found for "${category.name}". Add it to RAINFOREST_CATEGORY_MAP (${category.slug}:<id>).`,
  );
}

export function mapRainforestItem(item, index) {
  const price = item.price ?? item.price_lower ?? null;
  return {
    externalId: item.asin,
    title: item.title,
    image: httpsUrl(item.image),
    link: httpsUrl(item.link),
    price: toNumber(price?.value),
    currency: price?.currency || undefined,
    rank: toNumber(item.rank, item.position) ?? index + 1,
    rating: toNumber(item.rating),
    reviewCount: toNumber(item.ratings_total),
  };
}

export const rainforestProvider = {
  name: 'rainforest',
  marketplaces: ['amazon'],

  async fetchList({ category, limit }) {
    const categoryId = await resolveCategoryId(category);
    const data = await requestJson(
      LABEL,
      url('/request', { type: 'bestsellers', category_id: categoryId, amazon_domain: env.RAINFOREST_AMAZON_DOMAIN }),
    );
    if (data.request_info && data.request_info.success === false) {
      throw new ProviderError(`${LABEL}: ${data.request_info.message ?? 'request failed'}`);
    }
    const items = Array.isArray(data.bestsellers) ? data.bestsellers : [];
    return items
      .map(mapRainforestItem)
      .filter((item) => item.externalId && item.title)
      .sort((a, b) => a.rank - b.rank)
      .slice(0, limit);
  },

  /** Free call (no credits): plan and remaining credits, for the check script. */
  async account() {
    const data = await requestJson(`${LABEL} account`, url('/account', {}));
    return data.account_info ?? null;
  },
};
