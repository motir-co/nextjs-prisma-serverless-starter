// The billing page, reached by its own address (/billing). It sits under the
// (authed) group, so the group layout supplies the session redirect and the
// frame (inside the app shell, or directly on the page in a shell-less app);
// this page draws no chrome and reads no shell flag.

import { redirect } from 'next/navigation';
import { ShieldAlert } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { BillingPanel, type CheckoutResult } from '@/components/BillingPanel';
import { EmptyState } from '@/components/ui';
import { isBillingEnabled } from '@/lib/app-shell/flags';
import { getSession } from '@/lib/auth';
import { getBillingState } from '@/lib/billing/status';

function toCheckoutResult(value: string | undefined): CheckoutResult {
  return value === 'success' || value === 'cancelled' ? value : null;
}

export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<{ checkout?: string }>;
}) {
  const t = await getTranslations('billing');
  if (!isBillingEnabled()) {
    return (
      <EmptyState
        className="border-0 bg-transparent"
        icon={<ShieldAlert aria-hidden="true" className="h-6 w-6" />}
        title={t('notAvailable.title')}
        description={t('notAvailable.body')}
      />
    );
  }
  const session = await getSession();
  if (!session) redirect('/sign-in');
  const [{ state, currentPeriodEnd }, { checkout }] = await Promise.all([
    getBillingState(session.user.id),
    searchParams,
  ]);
  return (
    <BillingPanel
      state={state}
      periodEnd={currentPeriodEnd?.toISOString() ?? null}
      checkoutResult={toCheckoutResult(checkout)}
    />
  );
}
