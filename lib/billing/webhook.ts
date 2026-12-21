import type Stripe from 'stripe';
import { db } from '@/lib/db';
import { mapStripeStatus } from './status';

const HANDLED = new Set([
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
]);

function customerId(subscription: Stripe.Subscription): string {
  const { customer } = subscription;
  return typeof customer === 'string' ? customer : customer.id;
}

// In current Stripe API versions the period end lives on the subscription
// item, not on the subscription.
function periodEnd(subscription: Stripe.Subscription): Date | null {
  const end = subscription.items.data[0]?.current_period_end;
  return end ? new Date(end * 1000) : null;
}

/**
 * Applies a verified Stripe event to the stored subscription row, keyed by the
 * Stripe customer. Idempotent and order-safe: an event older than the row's
 * `lastEventAt` is ignored, a replay leaves the row unchanged, and an event
 * type this module does not handle is a no-op (the route still answers 200).
 * Returns true when a row was updated.
 */
export async function applyStripeEvent(event: Stripe.Event): Promise<boolean> {
  if (!HANDLED.has(event.type)) return false;
  const subscription = event.data.object as Stripe.Subscription;
  const row = await db.billingSubscription.findUnique({
    where: { stripeCustomerId: customerId(subscription) },
  });
  if (!row) return false;
  const eventAt = new Date(event.created * 1000);
  if (row.lastEventAt && eventAt < row.lastEventAt) return false;
  await db.billingSubscription.update({
    where: { id: row.id },
    data: {
      stripeSubscriptionId: subscription.id,
      status: mapStripeStatus(subscription.status),
      currentPeriodEnd: periodEnd(subscription),
      lastEventAt: eventAt,
    },
  });
  return true;
}
