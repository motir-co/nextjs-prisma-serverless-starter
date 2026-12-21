import { NextResponse } from 'next/server';
import Stripe from 'stripe';
import { isBillingEnabled } from '@/lib/app-shell/flags';
import { readBillingConfig } from '@/lib/billing/config';
import { BillingWebhookSignatureError } from '@/lib/billing/errors';
import { getStripe } from '@/lib/billing/stripe';
import { applyStripeEvent } from '@/lib/billing/webhook';

// POST /api/billing/webhook — called by Stripe, so it uses no session and sits
// under no auth gate; the signature over the RAW body is the authentication.
export async function POST(request: Request) {
  if (!isBillingEnabled()) return new NextResponse(null, { status: 404 });
  const signature = request.headers.get('stripe-signature');
  const payload = await request.text();
  try {
    if (!signature) throw new BillingWebhookSignatureError('missing stripe-signature header');
    const event = getStripe().webhooks.constructEvent(
      payload,
      signature,
      readBillingConfig().webhookSecret,
    );
    await applyStripeEvent(event);
    return NextResponse.json({ received: true });
  } catch (error) {
    if (error instanceof BillingWebhookSignatureError || isSignatureError(error)) {
      return NextResponse.json({ error: 'Invalid signature' }, { status: 400 });
    }
    throw error;
  }
}

function isSignatureError(error: unknown): boolean {
  return error instanceof Stripe.errors.StripeSignatureVerificationError;
}
