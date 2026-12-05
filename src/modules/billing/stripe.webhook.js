/**
 * Stripe webhook: keeps TrendBurst in sync with the client's Stripe account.
 * The client's Payment Links do the charging; this endpoint only listens.
 *
 * Setup (Stripe dashboard → Developers → Webhooks → Add endpoint):
 *   URL     https://api.trend-burst.com/api/billing/stripe/webhook
 *   Events  checkout.session.completed, customer.subscription.created,
 *           customer.subscription.updated, customer.subscription.deleted,
 *           invoice.paid
 *   Then put the endpoint's signing secret in STRIPE_WEBHOOK_SECRET.
 *
 * The signature is checked by hand (HMAC-SHA256, same as Stripe's SDK) so we
 * do not need the Stripe library or a secret API key for this.
 */
import crypto from 'node:crypto';

import mongoose from 'mongoose';

import { PLAN_IDS } from '../../config/constants.js';
import { env } from '../../config/env.js';
import { logActivity } from '../../models/ActivityLog.js';
import { Payment } from '../../models/Payment.js';
import { Subscription } from '../../models/Subscription.js';
import { User } from '../../models/User.js';

const TOLERANCE_SECONDS = 5 * 60;

export function verifyStripeSignature(rawBody, header, secret, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!header || !secret) return false;
  const parts = Object.groupBy
    ? Object.groupBy(header.split(',').map((kv) => kv.split('=')), ([key]) => key)
    : header.split(',').map((kv) => kv.split('=')).reduce((acc, [k, v]) => ((acc[k] ??= []).push([k, v]), acc), {});
  const timestamp = Number(parts.t?.[0]?.[1]);
  const signatures = (parts.v1 ?? []).map(([, value]) => value);
  if (!timestamp || signatures.length === 0) return false;
  if (Math.abs(nowSeconds - timestamp) > TOLERANCE_SECONDS) return false;

  const expected = crypto.createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');
  const expectedBuf = Buffer.from(expected, 'hex');
  return signatures.some((sig) => {
    const buf = Buffer.from(sig, 'hex');
    return buf.length === expectedBuf.length && crypto.timingSafeEqual(buf, expectedBuf);
  });
}

/** "price_1:basic:monthly,price_2:basic_addon:annual" → Map(priceId → { plan, billingCycle }) */
export function parsePriceMap(text = env.STRIPE_PRICE_MAP) {
  const map = new Map();
  for (const entry of text.split(',').map((s) => s.trim()).filter(Boolean)) {
    const [priceId, plan, billingCycle] = entry.split(':').map((s) => s.trim());
    if (priceId && PLAN_IDS.includes(plan)) {
      map.set(priceId, { plan, billingCycle: billingCycle === 'annual' ? 'annual' : 'monthly' });
    }
  }
  return map;
}

const toDate = (seconds) => (seconds ? new Date(seconds * 1000) : undefined);

function mapStatus(stripeSub) {
  if (stripeSub.cancel_at_period_end && ['active', 'trialing', 'past_due'].includes(stripeSub.status)) return 'cancelled';
  if (['active', 'trialing', 'past_due'].includes(stripeSub.status)) return 'active';
  if (stripeSub.status === 'canceled') return 'cancelled';
  if (['unpaid', 'incomplete_expired'].includes(stripeSub.status)) return 'expired';
  return null; // "incomplete": wait for the next event
}

async function findUser({ clientReferenceId, email }) {
  if (clientReferenceId && mongoose.isValidObjectId(clientReferenceId)) {
    const user = await User.findById(clientReferenceId);
    if (user) return user;
  }
  if (email) return User.findOne({ email: email.toLowerCase() });
  return null;
}

async function findSubscription({ subscriptionId, customerId }) {
  if (subscriptionId) {
    const byId = await Subscription.findOne({ stripeSubscriptionId: subscriptionId });
    if (byId) return byId;
  }
  if (customerId) return Subscription.findOne({ stripeCustomerId: customerId }).sort({ createdAt: -1 });
  return null;
}

async function onCheckoutCompleted(session) {
  const user = await findUser({ clientReferenceId: session.client_reference_id, email: session.customer_details?.email ?? session.customer_email });
  if (!user) return 'ignored: no matching user';

  const subscriptionId = typeof session.subscription === 'string' ? session.subscription : session.subscription?.id;
  const customerId = typeof session.customer === 'string' ? session.customer : session.customer?.id;

  let subscription = subscriptionId ? await Subscription.findOne({ stripeSubscriptionId: subscriptionId }) : null;
  if (!subscription) {
    // The plan is confirmed by the customer.subscription.* event that follows
    // (it carries the price id); until then assume Basic.
    const metaPlan = PLAN_IDS.includes(session.metadata?.plan) ? session.metadata.plan : 'basic';
    subscription = new Subscription({ user: user._id, plan: metaPlan, startDate: new Date(), source: 'stripe' });
  }
  subscription.set({ status: 'active', stripeCustomerId: customerId, stripeSubscriptionId: subscriptionId });
  await subscription.save();
  await logActivity({ user: user._id, action: 'subscription_updated', meta: { plan: subscription.plan, status: 'active', via: 'stripe_checkout' } });
  return 'ok';
}

async function onSubscriptionChanged(stripeSub, { deleted = false } = {}) {
  const customerId = typeof stripeSub.customer === 'string' ? stripeSub.customer : stripeSub.customer?.id;
  const subscription = await findSubscription({ subscriptionId: stripeSub.id, customerId });
  if (!subscription) return 'ignored: unknown subscription';

  const item = stripeSub.items?.data?.[0];
  const mapped = item?.price?.id ? parsePriceMap().get(item.price.id) : undefined;
  if (mapped) subscription.set({ plan: mapped.plan, billingCycle: mapped.billingCycle });
  else if (item?.price?.recurring?.interval) {
    subscription.billingCycle = item.price.recurring.interval === 'year' ? 'annual' : 'monthly';
  }

  // Newer Stripe API versions moved current_period_end onto the item.
  const periodEnd = toDate(stripeSub.current_period_end ?? item?.current_period_end);
  if (deleted) {
    subscription.set({ status: 'cancelled', endDate: toDate(stripeSub.ended_at) ?? new Date() });
  } else {
    const status = mapStatus(stripeSub);
    if (status) subscription.status = status;
    if (periodEnd) subscription.endDate = periodEnd;
  }
  subscription.stripeSubscriptionId = stripeSub.id;
  if (customerId) subscription.stripeCustomerId = customerId;
  await subscription.save();

  await logActivity({ user: subscription.user, action: 'subscription_updated', meta: { plan: subscription.plan, status: subscription.status, via: 'stripe' } });
  return 'ok';
}

async function onInvoicePaid(invoice) {
  const subscriptionId =
    (typeof invoice.subscription === 'string' ? invoice.subscription : invoice.subscription?.id) ??
    invoice.parent?.subscription_details?.subscription;
  const customerId = typeof invoice.customer === 'string' ? invoice.customer : invoice.customer?.id;
  const subscription = await findSubscription({ subscriptionId, customerId });
  if (!subscription) return 'ignored: unknown subscription';

  const exists = await Payment.exists({ stripeInvoiceId: invoice.id });
  if (exists) return 'duplicate';

  await Payment.create({
    user: subscription.user,
    subscription: subscription._id,
    amount: invoice.amount_paid ?? 0,
    currency: (invoice.currency ?? 'gbp').toUpperCase(),
    status: 'paid',
    paidAt: toDate(invoice.status_transitions?.paid_at) ?? toDate(invoice.created) ?? new Date(),
    stripeInvoiceId: invoice.id,
  });
  await logActivity({ user: subscription.user, action: 'payment_received', meta: { amount: invoice.amount_paid, currency: invoice.currency } });
  return 'ok';
}

export async function handleStripeEvent(event) {
  const object = event?.data?.object ?? {};
  switch (event?.type) {
    case 'checkout.session.completed':
      return onCheckoutCompleted(object);
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
      return onSubscriptionChanged(object);
    case 'customer.subscription.deleted':
      return onSubscriptionChanged(object, { deleted: true });
    case 'invoice.paid':
    case 'invoice.payment_succeeded':
      return onInvoicePaid(object);
    default:
      return 'ignored: event type';
  }
}

/** Express handler; must receive the raw body (express.raw). */
export async function stripeWebhookHandler(req, res) {
  if (!env.STRIPE_WEBHOOK_SECRET) {
    return res.status(503).json({ success: false, message: 'Stripe webhook is not configured' });
  }
  const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
  if (!verifyStripeSignature(raw, req.get('stripe-signature'), env.STRIPE_WEBHOOK_SECRET)) {
    return res.status(400).json({ success: false, message: 'Invalid signature' });
  }

  let event;
  try {
    event = JSON.parse(raw);
  } catch {
    return res.status(400).json({ success: false, message: 'Invalid JSON' });
  }

  const result = await handleStripeEvent(event);
  return res.json({ success: true, message: result });
}
