import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { isBillingEnabled } from '@/lib/app-shell/flags';
import { createPortalUrl } from '@/lib/billing/session';

// POST /api/billing/portal — opens the Stripe customer portal.
// Flag off → 404; no session → 401; no customer row yet → 409.
export async function POST() {
  if (!isBillingEnabled()) return new NextResponse(null, { status: 404 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const url = await createPortalUrl(session.user.id);
  if (!url) return NextResponse.json({ error: 'No billing customer yet' }, { status: 409 });
  return NextResponse.json({ url });
}
