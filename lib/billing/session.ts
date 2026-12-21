import { db } from '@/lib/db';
import { appOrigin, readBillingConfig } from './config';
import { getStripe } from './stripe';

/** The Stripe customer row for a user, creating the customer and the row on first use. */
async function ensureCustomer(userId: string, email: string): Promise<string> {
  const existing = await db.billingSubscription.findUnique({ where: { userId } });
  if (existing) return existing.stripeCustomerId;
  const customer = await getStripe().customers.create({ email, metadata: { userId } });
  await db.billingSubscription.create({ data: { userId, stripeCustomerId: customer.id } });
  return customer.id;
}

/** A subscription Checkout session for STRIPE_PRICE_ID; returns its URL. */
export async function createCheckoutUrl(userId: string, email: string): Promise<string> {
  const customer = await ensureCustomer(userId, email);
  const origin = appOrigin();
  const session = await getStripe().checkout.sessions.create({
    mode: 'subscription',
    customer,
    client_reference_id: userId,
    line_items: [{ price: readBillingConfig().priceId, quantity: 1 }],
    success_url: `${origin}/billing?checkout=success`,
    cancel_url: `${origin}/billing?checkout=cancelled`,
  });
  if (!session.url) throw new Error('Stripe returned a Checkout session with no URL.');
  return session.url;
}

/** A customer-portal session URL, or null when the user has no customer row yet. */
export async function createPortalUrl(userId: string): Promise<string | null> {
  const row = await db.billingSubscription.findUnique({ where: { userId } });
  if (!row) return null;
  const session = await getStripe().billingPortal.sessions.create({
    customer: row.stripeCustomerId,
    return_url: `${appOrigin()}/billing`,
  });
  return session.url;
}
