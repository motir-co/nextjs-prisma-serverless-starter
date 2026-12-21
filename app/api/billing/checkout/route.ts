import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { isBillingEnabled } from '@/lib/app-shell/flags';
import { createCheckoutUrl } from '@/lib/billing/session';

// POST /api/billing/checkout — starts a subscription Checkout session.
// Flag off → 404 before any Stripe code or key is touched.
export async function POST() {
  if (!isBillingEnabled()) return new NextResponse(null, { status: 404 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const url = await createCheckoutUrl(session.user.id, session.user.email);
  return NextResponse.json({ url });
}
