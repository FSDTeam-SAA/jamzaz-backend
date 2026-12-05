/**
 * Product-data providers.
 *
 * A provider turns "marketplace + category" into a ranked list of products.
 * The refresh job only talks to this interface, so plugging in the client's
 * real API (Rainforest, RapidAPI, etc.) means adding one file here and setting
 * DATA_PROVIDER in .env. Nothing else changes.
 *
 *   provider.name                       string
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
 *       estSales?    number   (estimated monthly sales, if the API has it)
 *     }>>
 */
import { env } from '../../../config/env.js';
import { demoProvider } from './demo.js';

const providers = {
  demo: demoProvider,
};

export function getProvider(name = env.DATA_PROVIDER) {
  const provider = providers[name];
  if (!provider) {
    throw new Error(`Unknown DATA_PROVIDER "${name}". Available: ${Object.keys(providers).join(', ')}`);
  }
  return provider;
}
