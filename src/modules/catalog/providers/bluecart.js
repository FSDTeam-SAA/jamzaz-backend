/**
 * Walmart best sellers from BlueCart API (Traject Data).
 * Docs: https://docs.trajectdata.com/bluecartapi
 *
 *   BLUECART_API_KEY        required
 *   BLUECART_CATEGORY_MAP   optional "our-slug:bluecart-category-id,…"
 *
 * BlueCart has no "bestsellers" request type, so we ask for the category (or,
 * without a map entry, a search for the category name) sorted by best_seller.
 * Walmart data is from walmart.com (USD): Walmart has no UK site.
 */
import { env } from '../../../config/env.js';
import { httpsUrl, parseMap, ProviderError, requestJson, toNumber } from './http.js';

const BASE = 'https://api.bluecartapi.com';
const LABEL = 'BlueCart (Walmart)';

function apiKey() {
  if (!env.BLUECART_API_KEY) throw new ProviderError(`${LABEL}: BLUECART_API_KEY is not set`);
  return env.BLUECART_API_KEY;
}

function url(path, params) {
  return `${BASE}${path}?${new URLSearchParams({ api_key: apiKey(), ...params })}`;
}

export function mapBlueCartItem(result, index) {
  const product = result.product ?? {};
  const offer = result.offers?.primary ?? {};
  const currency = offer.currency ?? (offer.currency_symbol === '$' ? 'USD' : undefined) ?? 'USD';
  return {
    externalId: product.item_id ? String(product.item_id) : product.product_id ? String(product.product_id) : undefined,
    title: product.title,
    image: httpsUrl(product.main_image) ?? httpsUrl(product.images?.[0]),
    link: httpsUrl(product.link),
    price: toNumber(offer.price),
    currency,
    rank: index + 1,
    rating: toNumber(product.rating),
    reviewCount: toNumber(product.ratings_total),
    sponsored: Boolean(product.sponsored ?? result.sponsored),
  };
}

export const blueCartProvider = {
  name: 'bluecart',
  marketplaces: ['walmart'],

  async fetchList({ category, limit }) {
    const categoryId = parseMap(env.BLUECART_CATEGORY_MAP)[category.slug];
    const params = categoryId
      ? { type: 'category', category_id: categoryId, sort_by: 'best_seller' }
      : { type: 'search', search_term: category.name, sort_by: 'best_seller' };

    const data = await requestJson(LABEL, url('/request', params));
    if (data.request_info && data.request_info.success === false) {
      throw new ProviderError(`${LABEL}: ${data.request_info.message ?? 'request failed'}`);
    }
    const results = data.category_results ?? data.search_results ?? [];
    const sorted = (Array.isArray(results) ? results : [])
      .slice()
      .sort((a, b) => (toNumber(a.position) ?? Infinity) - (toNumber(b.position) ?? Infinity));

    // Paid placements are not best sellers: drop them, then rank what is left.
    return sorted
      .map(mapBlueCartItem)
      .filter((item) => item.externalId && item.title && !item.sponsored)
      .slice(0, limit)
      .map(({ sponsored, ...item }, index) => ({ ...item, rank: index + 1 }));
  },

  /** Free call (no credits): plan and remaining credits, for the check script. */
  async account() {
    const data = await requestJson(`${LABEL} account`, url('/account', {}));
    if (data.request_info?.success === false) throw new ProviderError(`${LABEL}: ${data.request_info.message}`);
    return data.account_info ?? null;
  },
};
