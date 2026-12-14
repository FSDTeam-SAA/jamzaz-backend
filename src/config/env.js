import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ quiet: true });

// Treat `KEY=` (empty) in .env the same as an unset variable.
const raw = Object.fromEntries(
  Object.entries(process.env).map(([key, value]) => [key, value === '' ? undefined : value]),
);

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(4000),

    MONGODB_URI: z.string({ error: 'MONGODB_URI is required (MongoDB Atlas connection string)' }).min(1),

    // Comma-separated list of frontend origins allowed by CORS.
    CLIENT_URL: z.string().default('http://localhost:3000,http://localhost:3001'),

    JWT_ACCESS_SECRET: z
      .string({ error: 'JWT_ACCESS_SECRET is required' })
      .min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
    OTP_SECRET: z
      .string({ error: 'OTP_SECRET is required' })
      .min(32, 'OTP_SECRET must be at least 32 characters'),
    ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().int().positive().default(15),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(7),

    // e.g. ".trendburst.io" in production so the frontend (trendburst.io) and
    // API (api.trendburst.io) share the auth cookies. Leave empty locally.
    COOKIE_DOMAIN: z.string().optional(),
    // Number of reverse proxies in front of the API (Nginx/ALB). 0 = none.
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),

    SMTP_HOST: z.string().optional(),
    SMTP_PORT: z.coerce.number().int().positive().default(587),
    SMTP_SECURE: z.stringbool().default(false),
    SMTP_USER: z.string().optional(),
    SMTP_PASS: z.string().optional(),
    MAIL_FROM: z.string().default('TrendBurst <no-reply@trendburst.io>'),

    // --- Product data ---------------------------------------------------------
    // Which provider the 48-hour refresh uses (see src/modules/catalog/providers).
    // "demo", or per marketplace: "ebay:ebay,walmart:bluecart,amazon:rainforest"
    // (a marketplace left out keeps the demo data).
    DATA_PROVIDER: z.string().default('demo'),

    // eBay Browse API (developer.ebay.com → Application Keys).
    EBAY_CLIENT_ID: z.string().optional(),
    EBAY_CLIENT_SECRET: z.string().optional(),
    // Default: sandbox when the App ID contains "-SBX-", otherwise production.
    EBAY_ENVIRONMENT: z.enum(['production', 'sandbox']).optional(),
    EBAY_MARKETPLACE_ID: z.string().default('EBAY_GB'),
    // Optional fixed eBay category ids: "electronics:293,toys-and-games:220".
    EBAY_CATEGORY_MAP: z.string().default(''),

    // BlueCart API, Walmart data (bluecartapi.com).
    BLUECART_API_KEY: z.string().optional(),
    BLUECART_CATEGORY_MAP: z.string().default(''),

    // Rainforest API, Amazon data (rainforestapi.com).
    RAINFOREST_API_KEY: z.string().optional(),
    RAINFOREST_AMAZON_DOMAIN: z.string().default('amazon.co.uk'),
    RAINFOREST_CATEGORY_MAP: z.string().default(''),
    // Run the 48-hour refresh inside the API process. Set false if a server cron
    // job runs "npm run refresh" instead.
    REFRESH_SCHEDULER: z.stringbool().default(true),

    // --- Realtime ---------------------------------------------------------------
    // true when more than one API server runs (AWS Auto Scaling): Socket.IO
    // notices then reach users on every server, through MongoDB. Needs a replica
    // set (MongoDB Atlas is one), so keep it false for a local standalone MongoDB.
    REALTIME_MONGO_ADAPTER: z.stringbool().default(false),

    // --- Stripe (payment links + webhook) -------------------------------------
    // Signing secret of the webhook endpoint (whsec_...), from Stripe → Developers → Webhooks.
    STRIPE_WEBHOOK_SECRET: z.string().optional(),
    // Payment Link URLs (https://buy.stripe.com/...) shown on the Subscribe buttons.
    STRIPE_LINK_BASIC_MONTHLY: z.string().url().optional(),
    STRIPE_LINK_BASIC_ANNUAL: z.string().url().optional(),
    STRIPE_LINK_ADDON_MONTHLY: z.string().url().optional(),
    STRIPE_LINK_ADDON_ANNUAL: z.string().url().optional(),
    // Which Stripe price is which plan: "price_123:basic:monthly,price_456:basic_addon:annual".
    STRIPE_PRICE_MAP: z.string().default(''),
    // Optional: Stripe customer portal link, for "Manage subscription".
    STRIPE_PORTAL_URL: z.string().url().optional(),
  })
  .superRefine((value, ctx) => {
    // A real provider without its key would only fail at the next refresh; fail at start instead.
    const names = new Set(
      value.DATA_PROVIDER.split(',').map((part) => part.split(':').pop().trim()).filter(Boolean),
    );
    const needs = {
      ebay: ['EBAY_CLIENT_ID', 'EBAY_CLIENT_SECRET'],
      bluecart: ['BLUECART_API_KEY'],
      rainforest: ['RAINFOREST_API_KEY'],
    };
    for (const [name, keys] of Object.entries(needs)) {
      if (!names.has(name)) continue;
      for (const key of keys) {
        if (!value[key]) ctx.addIssue({ code: 'custom', path: [key], message: `${key} is required when DATA_PROVIDER uses "${name}"` });
      }
    }

    if (value.NODE_ENV === 'production' && !value.SMTP_HOST) {
      ctx.addIssue({
        code: 'custom',
        path: ['SMTP_HOST'],
        message: 'SMTP_HOST is required in production (OTP emails cannot be sent otherwise)',
      });
    }
  });

const parsed = schema.safeParse(raw);

if (!parsed.success) {
  const details = parsed.error.issues.map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`).join('\n');
  throw new Error(`Invalid environment configuration:\n${details}`);
}

export const env = {
  ...parsed.data,
  CLIENT_ORIGINS: parsed.data.CLIENT_URL.split(',').map((origin) => origin.trim()).filter(Boolean),
  isProduction: parsed.data.NODE_ENV === 'production',
  isTest: parsed.data.NODE_ENV === 'test',
};
