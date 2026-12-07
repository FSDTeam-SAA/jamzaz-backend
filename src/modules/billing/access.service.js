/**
 * Who can see product data.
 *
 *   trial     3 days of full access after the email is verified
 *   active    paid subscription (Stripe)
 *   ending    cancelled, but paid until endDate
 *   expired   nothing: hard paywall, no free users
 *   admin     admins always see everything
 */
import { PLANS, TRIAL_DAYS, TRIAL_PLAN } from '../../config/constants.js';
import { env } from '../../config/env.js';
import { logActivity } from '../../models/ActivityLog.js';
import { Subscription } from '../../models/Subscription.js';
import { ApiError } from '../../utils/ApiError.js';

const DAY = 24 * 60 * 60 * 1000;

export async function latestSubscription(userId) {
  return Subscription.findOne({ user: userId }).sort({ createdAt: -1 }).lean();
}

export function describeAccess(user, subscription, now = new Date()) {
  if (user.role === 'admin') {
    return { state: 'admin', hasAccess: true, categoryAccess: true, plan: null, planLabel: 'Admin', endsAt: null, daysLeft: null };
  }

  const base = { plan: subscription?.plan ?? null, planLabel: subscription ? PLANS[subscription.plan]?.label : null };
  const daysUntil = (date) => Math.max(Math.ceil((new Date(date) - now) / DAY), 0);

  if (subscription?.status === 'trialing' && subscription.trialEndsAt && new Date(subscription.trialEndsAt) > now) {
    return {
      ...base,
      state: 'trial',
      hasAccess: true,
      categoryAccess: PLANS[subscription.plan]?.categoryAccess ?? false,
      endsAt: subscription.trialEndsAt,
      daysLeft: daysUntil(subscription.trialEndsAt),
    };
  }

  const paidUntilOk = !subscription?.endDate || new Date(subscription.endDate) > now;
  if (subscription?.status === 'active' && paidUntilOk) {
    return {
      ...base,
      state: 'active',
      hasAccess: true,
      categoryAccess: PLANS[subscription.plan]?.categoryAccess ?? false,
      billingCycle: subscription.billingCycle,
      endsAt: subscription.endDate ?? null,
      daysLeft: subscription.endDate ? daysUntil(subscription.endDate) : null,
    };
  }

  if (subscription?.status === 'cancelled' && subscription.endDate && new Date(subscription.endDate) > now) {
    return {
      ...base,
      state: 'ending',
      hasAccess: true,
      categoryAccess: PLANS[subscription.plan]?.categoryAccess ?? false,
      endsAt: subscription.endDate,
      daysLeft: daysUntil(subscription.endDate),
    };
  }

  return {
    ...base,
    state: 'expired',
    hasAccess: false,
    categoryAccess: false,
    endsAt: subscription?.trialEndsAt ?? subscription?.endDate ?? null,
    daysLeft: 0,
    hadTrial: Boolean(subscription),
  };
}

export async function getAccess(user) {
  return describeAccess(user, user.role === 'admin' ? null : await latestSubscription(user._id));
}

/** Starts the free trial the first time a user verifies their email. Never twice. */
export async function startTrialIfNew(user) {
  if (user.role === 'admin') return null;
  const exists = await Subscription.exists({ user: user._id });
  if (exists) return null;

  const now = new Date();
  const subscription = await Subscription.create({
    user: user._id,
    plan: TRIAL_PLAN,
    billingCycle: 'monthly',
    status: 'trialing',
    source: 'trial',
    startDate: now,
    trialEndsAt: new Date(now.getTime() + TRIAL_DAYS * DAY),
  });
  await logActivity({ user: user._id, action: 'trial_started', meta: { endsAt: subscription.trialEndsAt } });
  return subscription;
}

function withUser(url, user) {
  if (!url) return null;
  const link = new URL(url);
  // Stripe Payment Links pass these on to the checkout session, which is how
  // the webhook knows which TrendBurst account paid.
  link.searchParams.set('client_reference_id', String(user._id));
  link.searchParams.set('prefilled_email', user.email);
  return link.toString();
}

/** Plans with prices and the user's personal Stripe links (null until configured). */
export function plansFor(user) {
  return [
    {
      id: 'basic',
      label: PLANS.basic.label,
      prices: PLANS.basic.prices,
      features: ['Top 10 overall on Amazon, eBay and Walmart', 'Top 1 comparison across platforms', '3D charts for every list', 'Fresh data every 48 hours'],
      links: { monthly: withUser(env.STRIPE_LINK_BASIC_MONTHLY, user), annual: withUser(env.STRIPE_LINK_BASIC_ANNUAL, user) },
    },
    {
      id: 'basic_addon',
      label: PLANS.basic_addon.label,
      prices: PLANS.basic_addon.prices,
      features: ['Everything in Basic', 'Top 10 for every category', 'Deeper charts and price history', 'Profit on bulk buys calculator'],
      links: { monthly: withUser(env.STRIPE_LINK_ADDON_MONTHLY, user), annual: withUser(env.STRIPE_LINK_ADDON_ANNUAL, user) },
    },
  ];
}

// --- Middleware ---------------------------------------------------------------

/** Blocks product data unless the user is in their trial or has paid. */
export async function requireAccess(req, _res, next) {
  req.access = await getAccess(req.user);
  if (!req.access.hasAccess) {
    throw ApiError.forbidden('Your free trial has ended. Subscribe to keep seeing trending products.', {
      code: 'SUBSCRIPTION_REQUIRED',
    });
  }
  next();
}

/** Category lists are part of the Add-on. */
export function requireCategoryAccess(req) {
  if (!req.access?.categoryAccess) {
    throw ApiError.forbidden('Category Top 10 lists are part of the Basic + Add-on plan.', {
      code: 'PLAN_UPGRADE_REQUIRED',
    });
  }
}
