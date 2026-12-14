/**
 * Product-data providers.
 *
 * A provider turns "marketplace + category" into a ranked list of products.
 * The refresh job only talks to this interface.
 *
 *   provider.name                       string
 *   provider.marketplaces?              marketplaces it can serve (none = all)
 *   provider.fetchList({ marketplace, category, limit })
 *     marketplace  'amazon' | 'ebay' | 'walmart'
 *     category     { name, slug }
 *     limit        how many products to return
 *   → Promise<Array<{
 *       externalId   string   (ASIN, eBay item id, Walmart item id)
 *       title        string
 *       image?       string   (https URL)
 *       link?        string
 *       price?       number   (major units, e.g. 12.99)
 *       currency?    string   ('GBP', 'USD')
 *       rank         number   (1 = best seller in this list)
 *       rating?      number   (0–5)
 *       reviewCount? number
 *       estSales?    number   (sales signal, if the API has one)
 *     }>>
 *
 * DATA_PROVIDER in .env picks the provider:
 *   demo                                        fake data everywhere
 *   ebay:ebay,walmart:bluecart,amazon:rainforest per marketplace; a marketplace
 *                                                left out uses demo
 */
import { MARKETPLACE_IDS } from '../../../config/constants.js';
import { env } from '../../../config/env.js';
import { blueCartProvider } from './bluecart.js';
import { demoProvider } from './demo.js';
import { ebayProvider } from './ebay.js';
import { rainforestProvider } from './rainforest.js';

export const providers = {
  demo: demoProvider,
  ebay: ebayProvider,
  bluecart: blueCartProvider,
  rainforest: rainforestProvider,
};

/** "ebay:ebay,walmart:bluecart" → { amazon: 'demo', ebay: 'ebay', walmart: 'bluecart' }. Throws on mistakes. */
export function resolveProviderPlan(setting = env.DATA_PROVIDER) {
  const text = String(setting ?? '').trim() || 'demo';
  const plan = Object.fromEntries(MARKETPLACE_IDS.map((id) => [id, 'demo']));

  if (!text.includes(':')) {
    for (const id of MARKETPLACE_IDS) plan[id] = text;
  } else {
    for (const pair of text.split(',')) {
      if (!pair.trim()) continue;
      const [marketplace, name] = pair.split(':').map((part) => part?.trim());
      if (!MARKETPLACE_IDS.includes(marketplace)) {
        throw new Error(`DATA_PROVIDER: unknown marketplace "${marketplace}". Use ${MARKETPLACE_IDS.join(', ')}.`);
      }
      plan[marketplace] = name;
    }
  }

  for (const [marketplace, name] of Object.entries(plan)) {
    const provider = providers[name];
    if (!provider) {
      throw new Error(`Unknown DATA_PROVIDER "${name}". Available: ${Object.keys(providers).join(', ')}`);
    }
    if (provider.marketplaces && !provider.marketplaces.includes(marketplace)) {
      throw new Error(`DATA_PROVIDER: "${name}" only serves ${provider.marketplaces.join(', ')}, not ${marketplace}.`);
    }
  }
  return plan;
}

/** Text for logs and the admin page, e.g. "amazon:demo, ebay:ebay, walmart:bluecart" or just "demo". */
export function describePlan(plan) {
  const names = new Set(Object.values(plan));
  if (names.size === 1) return [...names][0];
  return Object.entries(plan).map(([marketplace, name]) => `${marketplace}:${name}`).join(', ');
}

export function getProvider(setting = env.DATA_PROVIDER) {
  const plan = resolveProviderPlan(setting);
  const names = new Set(Object.values(plan));
  if (names.size === 1) return providers[[...names][0]];

  return {
    name: describePlan(plan),
    fetchList: (options) => providers[plan[options.marketplace]].fetchList(options),
  };
}
