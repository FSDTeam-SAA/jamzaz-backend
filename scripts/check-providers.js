/**
 * Checks the real data providers' keys without touching the database.
 *
 *   npm run check:providers                 keys only (free: no API credits used)
 *   npm run check:providers -- --sample     also fetch one category list per provider
 *   npm run check:providers -- --sample --category "Toys & Games" ebay
 *
 * --sample spends credits: about 1–2 BlueCart/Rainforest requests per provider,
 * and ~40 eBay calls (out of the daily limit).
 */
import { DEFAULT_CATEGORIES } from '../src/config/defaultCategories.js';
import { env } from '../src/config/env.js';
import { slugify } from '../src/models/Category.js';
import { describePlan, providers, resolveProviderPlan } from '../src/modules/catalog/providers/index.js';
import { isSandbox } from '../src/modules/catalog/providers/ebay.js';

const args = process.argv.slice(2);
const sample = args.includes('--sample');
const categoryArg = args.includes('--category') ? args[args.indexOf('--category') + 1] : null;
const only = args.filter((arg, i) => !arg.startsWith('--') && args[i - 1] !== '--category');

const checks = [
  { name: 'ebay', marketplace: 'ebay', configured: Boolean(env.EBAY_CLIENT_ID && env.EBAY_CLIENT_SECRET) },
  { name: 'bluecart', marketplace: 'walmart', configured: Boolean(env.BLUECART_API_KEY) },
  { name: 'rainforest', marketplace: 'amazon', configured: Boolean(env.RAINFOREST_API_KEY) },
].filter((check) => only.length === 0 || only.includes(check.name));

try {
  console.info(`DATA_PROVIDER now: ${describePlan(resolveProviderPlan())}\n`);
} catch (error) {
  console.error(`DATA_PROVIDER is invalid: ${error.message}\n`);
}

const categoryName = categoryArg ?? DEFAULT_CATEGORIES[0];
const category = { name: categoryName, slug: slugify(categoryName) };
let failed = false;

for (const check of checks) {
  const provider = providers[check.name];
  if (!check.configured) {
    console.info(`- ${check.name}: no key set, skipped`);
    continue;
  }
  try {
    const account = await provider.account();
    console.info(`✓ ${check.name}: key works`, summarize(check.name, account));
    if (check.name === 'ebay' && isSandbox()) {
      console.info('  ⚠ sandbox keys: test data only. Real eBay products need the PRODUCTION keyset.');
    }

    if (sample) {
      const items = await provider.fetchList({ marketplace: check.marketplace, category, limit: 10 });
      console.info(`  ${category.name}: ${items.length} products`);
      for (const item of items.slice(0, 10)) {
        const price = item.price != null ? `${item.price} ${item.currency ?? ''}`.trim() : '—';
        const extra = [item.rating != null && `★${item.rating}`, item.estSales != null && `sold ${item.estSales}`].filter(Boolean).join(' ');
        console.info(`   ${String(item.rank).padStart(2)}. ${item.title.slice(0, 70)} | ${price} ${extra}`);
      }
    }
  } catch (error) {
    failed = true;
    console.error(`✗ ${check.name}: ${error.message}`);
  }
}

if (!sample) console.info('\nAdd --sample to fetch one real list (uses API credits).');
process.exitCode = failed ? 1 : 0;

function summarize(name, account) {
  if (!account) return '';
  if (name === 'ebay') return `(${account.environment}, ${account.marketplace})`;
  const parts = [account.plan && `plan ${account.plan}`, account.credits_remaining != null && `${account.credits_remaining} credits left${account.credits_reset_at ? ` (resets ${account.credits_reset_at.slice(0, 10)})` : ''}`];
  return parts.filter(Boolean).length ? `(${parts.filter(Boolean).join(', ')})` : '';
}
