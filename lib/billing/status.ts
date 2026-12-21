import { db } from '@/lib/db';

export type BillingStatus = 'trialing' | 'active' | 'past_due' | 'incomplete' | 'canceled';
export type BillingState = 'none' | BillingStatus;

/**
 * Maps a Stripe subscription status to the page's five stored statuses.
 * - `unpaid` means payment failed and retries are exhausted: the person's fix
 *   is the same as for past_due (update the payment method), so it maps there.
 * - `incomplete_expired` (checkout never completed) and `paused` (no access
 *   until resumed) both leave the person without a subscription, so canceled.
 * - the rest pass through unchanged.
 */
export function mapStripeStatus(stripeStatus: string): BillingStatus {
  switch (stripeStatus) {
    case 'trialing':
    case 'active':
    case 'past_due':
    case 'incomplete':
    case 'canceled':
      return stripeStatus;
    case 'unpaid':
      return 'past_due';
    case 'incomplete_expired':
    case 'paused':
      return 'canceled';
    default:
      // A status Stripe adds later: treat as canceled rather than invent access.
      return 'canceled';
  }
}

export interface BillingSnapshot {
  state: BillingState;
  currentPeriodEnd: Date | null;
}

/** The page's state for one user: `none` when there is no row or no status yet. */
export async function getBillingState(userId: string): Promise<BillingSnapshot> {
  const row = await db.billingSubscription.findUnique({ where: { userId } });
  if (!row?.status) return { state: 'none', currentPeriodEnd: null };
  return { state: mapStripeStatus(row.status), currentPeriodEnd: row.currentPeriodEnd };
}
