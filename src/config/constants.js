// Plans. Stripe charges the money; these prices are only shown on the site.
// Basic = overall Top 10 per marketplace. Add-on = category Top 10, deeper charts,
// profit-on-bulk-buys calculator. Add-on price is not decided yet (null).
export const PLANS = {
  basic: {
    label: 'Basic',
    categoryAccess: false,
    prices: { monthly: 999, annual: 9900 }, // pence
  },
  basic_addon: {
    label: 'Basic + Add-on',
    categoryAccess: true,
    prices: { monthly: null, annual: null },
  },
};
export const PLAN_IDS = Object.keys(PLANS);
export const CURRENCY = 'GBP';

export const BILLING_CYCLES = ['monthly', 'annual'];
export const SUBSCRIPTION_STATUSES = ['trialing', 'active', 'cancelled', 'expired'];

// New users get full access for this long after verifying their email,
// then everything is locked until they subscribe (no free users).
export const TRIAL_DAYS = 3;
// What a trial unlocks: everything, so they see the full value.
export const TRIAL_PLAN = 'basic_addon';

// --- Product data -------------------------------------------------------------
// How many products each list shows, and how many we fetch per list
// (a few extra, so the Top 10 still fills up if some items are incomplete).
export const TOP_N = 10;
export const FETCH_N = 15;
export const REFRESH_INTERVAL_HOURS = 48;
// A run still "running" after this long is treated as crashed.
export const REFRESH_STALE_MINUTES = 90;
// Key used for the "all categories" list.
export const ALL_CATEGORIES = 'all';

export const MARKETPLACES = {
  amazon: 'Amazon',
  ebay: 'eBay',
  walmart: 'Walmart',
};
export const MARKETPLACE_IDS = Object.keys(MARKETPLACES);

export const USER_ROLES = ['user', 'admin'];
export const USER_STATUSES = ['active', 'suspended'];

export const ACTIVITY_ACTIONS = [
  'signup',
  'login',
  'email_verified',
  'password_reset',
  'password_changed',
  'view_product',
  'save_product',
  'subscription_updated',
  'user_banned',
  'user_unbanned',
  'product_updated',
  'unsave_product',
  'trial_started',
  'payment_received',
  'data_refreshed',
];

// "Usage" column in admin → user management: activity count over the last 7 days.
export const USAGE_WINDOW_DAYS = 7;
export const USAGE_THRESHOLDS = { high: 50, medium: 10 };

export const OTP_PURPOSES = ['verify', 'reset'];
export const OTP_TTL_MS = 10 * 60 * 1000;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
export const RESET_TOKEN_TTL_MS = 10 * 60 * 1000;

// Two tabs refreshing at the same moment both present the same refresh token.
// Within this window a just-rotated token is accepted instead of being treated as theft.
export const REFRESH_REUSE_GRACE_MS = 30 * 1000;

export const BCRYPT_ROUNDS = 12;
