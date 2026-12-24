'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { Button, ErrorState, Pill, SectionLabel, useToast } from '@/components/ui';
import { openBillingDestination } from '@/lib/billing/destination';
import type { BillingState } from '@/lib/billing/status';

export type CheckoutResult = 'success' | 'cancelled' | null;
type Endpoint = '/api/billing/checkout' | '/api/billing/portal';

const PILL: Record<BillingState, React.ComponentProps<typeof Pill>> = {
  none: { tone: 'neutral' },
  trialing: { severity: 'info' },
  active: { severity: 'success' },
  past_due: { severity: 'warning' },
  incomplete: { severity: 'warning' },
  canceled: { tone: 'archived' },
};

const STATUS_KEY: Record<BillingState, string> = {
  none: 'none',
  trialing: 'trialing',
  active: 'active',
  past_due: 'pastDue',
  incomplete: 'incomplete',
  canceled: 'canceled',
};

interface Action {
  labelKey: string;
  endpoint: Endpoint;
  variant: 'primary' | 'secondary';
}

const ACTION: Record<BillingState, Action> = {
  none: { labelKey: 'startCheckout', endpoint: '/api/billing/checkout', variant: 'primary' },
  trialing: { labelKey: 'manage', endpoint: '/api/billing/portal', variant: 'secondary' },
  active: { labelKey: 'manage', endpoint: '/api/billing/portal', variant: 'secondary' },
  past_due: { labelKey: 'updatePayment', endpoint: '/api/billing/portal', variant: 'primary' },
  incomplete: { labelKey: 'finishCheckout', endpoint: '/api/billing/checkout', variant: 'primary' },
  canceled: { labelKey: 'startCheckout', endpoint: '/api/billing/checkout', variant: 'primary' },
};

/**
 * The billing page's content for every subscription state. Draws no chrome of
 * its own: the (authed) group layout supplies the frame, in either shape.
 */
export function BillingPanel({
  state,
  periodEnd,
  checkoutResult,
}: {
  state: BillingState;
  periodEnd: string | null;
  checkoutResult: CheckoutResult;
}) {
  const t = useTranslations('billing');
  const locale = useLocale();
  const { toast } = useToast();
  const router = useRouter();
  const [stripeTabOpened, setStripeTabOpened] = useState(false);
  const [pending, setPending] = useState<Endpoint | null>(null);
  const [failed, setFailed] = useState<Endpoint | null>(null);

  useEffect(() => {
    if (checkoutResult === 'success') toast({ variant: 'success', title: t('toast.success') });
    if (checkoutResult === 'cancelled') toast({ variant: 'warning', title: t('toast.cancelled') });
    // Show the return toast once per arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkoutResult]);

  // With Stripe in a tab of its own this page stays open, showing the state from
  // before. Read it again when the person comes back, so they are not offered a
  // second checkout for the subscription they just bought.
  useEffect(() => {
    if (!stripeTabOpened) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') router.refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [stripeTabOpened, router]);

  async function open(endpoint: Endpoint) {
    // First, while the browser still counts this as the person's own press.
    const destination = openBillingDestination();
    if (!destination) {
      setFailed(endpoint);
      return;
    }
    setFailed(null);
    setPending(endpoint);
    try {
      const response = await fetch(endpoint, { method: 'POST' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const { url } = (await response.json()) as { url: string };
      destination.go(url);
      if (destination.ownTab) {
        setStripeTabOpened(true);
        setPending(null);
      }
    } catch {
      destination.abandon();
      setPending(null);
      setFailed(endpoint);
    }
  }

  if (failed) {
    return (
      <>
        <h1 className="text-xl font-semibold text-(--el-text-strong)">{t('title')}</h1>
        <ErrorState
          title={t('error.title')}
          description={t('error.body')}
          retry={() => void open(failed)}
          retryLabel={t('retry')}
        />
      </>
    );
  }

  const date = periodEnd
    ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(
        new Date(periodEnd),
      )
    : '';
  const summaryKey = `summary.${STATUS_KEY[state]}` as const;
  const summary =
    pending === '/api/billing/checkout' ? t('openingCheckout') : t(summaryKey, { date });
  const action = ACTION[state];

  return (
    <>
      <h1 className="text-xl font-semibold text-(--el-text-strong)">{t('title')}</h1>
      <section>
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <SectionLabel label={t('subscription')} />
            <p className="text-sm text-(--el-text-secondary)">{summary}</p>
          </div>
          <Pill {...PILL[state]}>{t(`status.${STATUS_KEY[state]}`)}</Pill>
        </div>
        <div className="mt-4 flex gap-2">
          <Button
            type="button"
            variant={action.variant}
            loading={pending === action.endpoint}
            disabled={pending !== null}
            onClick={() => void open(action.endpoint)}
          >
            {t(action.labelKey)}
          </Button>
        </div>
      </section>
    </>
  );
}
