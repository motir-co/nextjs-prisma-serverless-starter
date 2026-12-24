// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider, createTranslator } from 'next-intl';
import en from '@/messages/en.json';
import zh from '@/messages/zh.json';

const navigation = vi.hoisted(() => ({
  redirect: vi.fn((to: string) => {
    throw new Error(`NEXT_REDIRECT:${to}`);
  }),
  router: { replace: vi.fn(), refresh: vi.fn() },
}));
vi.mock('next/navigation', () => ({
  usePathname: () => '/billing',
  useRouter: () => navigation.router,
  redirect: navigation.redirect,
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
const auth = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock('@/lib/auth', () => ({ getSession: auth.getSession }));
vi.mock('@/lib/auth/client', () => ({ signOut: vi.fn() }));
const state = vi.hoisted(() => ({ getBillingState: vi.fn() }));
vi.mock('@/lib/billing/status', () => ({ getBillingState: state.getBillingState }));
vi.mock('next-intl/server', () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: 'en', messages: en, namespace } as never),
}));

import AuthedLayout from '@/app/(authed)/layout';
import BillingPage from '@/app/(authed)/billing/page';
import BillingLoading from '@/app/(authed)/billing/loading';
import { BillingPanel } from '@/components/BillingPanel';
import { ToastProvider } from '@/components/ui';

function withIntl(node: ReactNode, locale: 'en' | 'zh' = 'en') {
  return (
    <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : zh}>
      <ToastProvider>{node}</ToastProvider>
    </NextIntlClientProvider>
  );
}

const assign = vi.fn();
const fetchMock = vi.fn();

beforeEach(() => {
  auth.getSession.mockResolvedValue({ user: { id: 'u1', email: 'ada@example.com' } });
  state.getBillingState.mockResolvedValue({ state: 'none', currentPeriodEnd: null });
  vi.stubEnv('BILLING_ENABLED', 'true');
  vi.stubGlobal('fetch', fetchMock);
  Object.defineProperty(window, 'location', { value: { assign }, configurable: true });
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('BillingPanel states', () => {
  const END = '2027-01-15T00:00:00.000Z';
  it.each([
    ['none', null, 'No subscription', 'Start checkout', /No subscription yet/],
    [
      'trialing',
      END,
      'Trial',
      'Manage billing',
      /Trial ends on Jan 15, 2027\. Renews on Jan 15, 2027\./,
    ],
    ['active', END, 'Active', 'Manage billing', /Renews on Jan 15, 2027\./],
    ['past_due', END, 'Payment past due', 'Update payment method', /last payment failed/],
    ['incomplete', null, 'Incomplete', 'Finish checkout', /checkout was not completed/],
    ['canceled', END, 'Canceled', 'Start checkout', /ended on Jan 15, 2027\./],
  ] as const)('renders %s', (status, end, pill, action, summary) => {
    render(withIntl(<BillingPanel state={status} periodEnd={end} checkoutResult={null} />));
    expect(screen.getByRole('heading', { level: 1, name: 'Billing' })).toBeTruthy();
    expect(screen.getByText(pill)).toBeTruthy();
    expect(screen.getByRole('button', { name: action })).toBeTruthy();
    expect(screen.getByText(summary)).toBeTruthy();
  });

  it('formats the date in the locale', () => {
    render(
      withIntl(
        <BillingPanel state="active" periodEnd="2027-01-15T00:00:00.000Z" checkoutResult={null} />,
        'zh',
      ),
    );
    expect(screen.getByText(/2027/)).toBeTruthy();
  });
});

describe('BillingPanel actions', () => {
  it('posts to checkout, shows the pending state, then follows the URL', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ url: 'https://checkout.test/s' }),
    });
    render(withIntl(<BillingPanel state="none" periodEnd={null} checkoutResult={null} />));
    fireEvent.click(screen.getByRole('button', { name: 'Start checkout' }));
    expect(screen.getByText('Opening checkout…')).toBeTruthy();
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://checkout.test/s'));
    expect(fetchMock).toHaveBeenCalledWith('/api/billing/checkout', { method: 'POST' });
  });

  it('posts to the portal for an active subscription', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ url: 'https://portal.test/p' }) });
    render(withIntl(<BillingPanel state="active" periodEnd={null} checkoutResult={null} />));
    fireEvent.click(screen.getByRole('button', { name: 'Manage billing' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://portal.test/p'));
    expect(fetchMock).toHaveBeenCalledWith('/api/billing/portal', { method: 'POST' });
  });

  it('shows a retryable error when the request fails, then retries', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 502 });
    render(withIntl(<BillingPanel state="past_due" periodEnd={null} checkoutResult={null} />));
    fireEvent.click(screen.getByRole('button', { name: 'Update payment method' }));
    await screen.findByText("Couldn't open billing");
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ url: 'https://portal.test/r' }),
    });
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://portal.test/r'));
  });

  it('shows the error when fetch itself rejects', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));
    render(withIntl(<BillingPanel state="none" periodEnd={null} checkoutResult={null} />));
    fireEvent.click(screen.getByRole('button', { name: 'Start checkout' }));
    await screen.findByText("Couldn't open billing");
  });
});

// Stripe refuses to be shown in a frame (MOTIR-13327). The real tab, frame and
// pop-up rules are in tests/e2e/billing-framed.spec.ts.
describe('BillingPanel inside a frame', () => {
  const tab = { opener: window as Window | null, location: { replace: vi.fn() }, close: vi.fn() };
  const openTab = vi.fn();

  beforeEach(() => {
    tab.opener = window;
    openTab.mockReturnValue(tab);
    vi.stubGlobal('top', {});
    vi.stubGlobal('open', openTab);
  });

  function showTab(visibility: 'visible' | 'hidden') {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(visibility);
    document.dispatchEvent(new Event('visibilitychange'));
  }

  it.each([
    ['none', 'Start checkout', '/api/billing/checkout'],
    ['active', 'Manage billing', '/api/billing/portal'],
  ] as const)('%s: opens Stripe in a new tab and stays usable', async (status, name, endpoint) => {
    fetchMock.mockImplementation(async () => {
      // The tab is already open: a browser would block one opened after this.
      expect(openTab).toHaveBeenCalledWith('', '_blank');
      return { ok: true, json: async () => ({ url: 'https://stripe.test/s' }) };
    });
    render(withIntl(<BillingPanel state={status} periodEnd={null} checkoutResult={null} />));
    const button = screen.getByRole<HTMLButtonElement>('button', { name });
    fireEvent.click(button);
    await waitFor(() => expect(tab.location.replace).toHaveBeenCalledWith('https://stripe.test/s'));
    expect(fetchMock).toHaveBeenCalledWith(endpoint, { method: 'POST' });
    expect(tab.opener).toBeNull();
    expect(assign).not.toHaveBeenCalled();
    await waitFor(() => expect(button.disabled).toBe(false));
  });

  it('reads the subscription again when the person comes back from the tab', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ url: 'https://stripe.test/s' }) });
    render(withIntl(<BillingPanel state="none" periodEnd={null} checkoutResult={null} />));
    showTab('visible');
    expect(navigation.router.refresh).not.toHaveBeenCalled();

    const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Start checkout' });
    fireEvent.click(button);
    await waitFor(() => expect(tab.location.replace).toHaveBeenCalled());
    await waitFor(() => expect(button.disabled).toBe(false));
    showTab('hidden');
    expect(navigation.router.refresh).not.toHaveBeenCalled();
    showTab('visible');
    expect(navigation.router.refresh).toHaveBeenCalledTimes(1);
  });

  it('closes the empty tab when the request fails', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 502 });
    render(withIntl(<BillingPanel state="none" periodEnd={null} checkoutResult={null} />));
    fireEvent.click(screen.getByRole('button', { name: 'Start checkout' }));
    await screen.findByText("Couldn't open billing");
    expect(tab.close).toHaveBeenCalledTimes(1);
  });

  it('asks Stripe for nothing when the browser refuses the tab, and can be retried', async () => {
    openTab.mockReturnValueOnce(null);
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ url: 'https://stripe.test/s' }) });
    render(withIntl(<BillingPanel state="none" periodEnd={null} checkoutResult={null} />));
    fireEvent.click(screen.getByRole('button', { name: 'Start checkout' }));
    await screen.findByText("Couldn't open billing");
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(tab.location.replace).toHaveBeenCalledWith('https://stripe.test/s'));
  });
});

describe('return toasts', () => {
  it('announces a completed checkout', async () => {
    render(withIntl(<BillingPanel state="active" periodEnd={null} checkoutResult="success" />));
    await screen.findByText('Checkout complete. Your subscription is active.');
  });
  it('announces a cancelled checkout', async () => {
    render(withIntl(<BillingPanel state="none" periodEnd={null} checkoutResult="cancelled" />));
    await screen.findByText('Checkout cancelled. You were not charged.');
  });
});

describe('the billing page', () => {
  const params = (checkout?: string) => Promise.resolve({ checkout });

  it('shows the not-available state when billing is off', async () => {
    vi.stubEnv('BILLING_ENABLED', '');
    render(withIntl(await BillingPage({ searchParams: params() })));
    expect(screen.getByText("Billing isn't available")).toBeTruthy();
    expect(state.getBillingState).not.toHaveBeenCalled();
  });

  it('redirects to sign-in without a session', async () => {
    auth.getSession.mockResolvedValue(null);
    await expect(BillingPage({ searchParams: params() })).rejects.toThrow('NEXT_REDIRECT:/sign-in');
  });

  it('renders the stored state and the checkout return toast', async () => {
    state.getBillingState.mockResolvedValue({
      state: 'active',
      currentPeriodEnd: new Date('2027-01-15T00:00:00Z'),
    });
    render(withIntl(await BillingPage({ searchParams: params('success') })));
    expect(screen.getByText('Active')).toBeTruthy();
    await screen.findByText('Checkout complete. Your subscription is active.');
  });

  it('ignores an unknown checkout value', async () => {
    render(withIntl(await BillingPage({ searchParams: params('weird') })));
    expect(screen.queryByText(/Checkout (complete|cancelled)/)).toBeNull();
  });

  it('has a loading state', async () => {
    render(withIntl(await BillingLoading()));
    expect(screen.getByText('Loading billing status').getAttribute('role')).toBe('status');
  });
});

describe('billing inside both frame shapes', () => {
  async function renderBilling(shell: boolean) {
    vi.stubEnv('APP_SHELL_ENABLED', shell ? 'true' : '');
    const page = await BillingPage({ searchParams: Promise.resolve({}) });
    return render(withIntl(await AuthedLayout({ children: page })));
  }

  it('shell-less: no chrome, no dashboard link, sign-out last', async () => {
    const { container } = await renderBilling(false);
    expect(container.querySelector('aside')).toBeNull();
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(container.querySelector('a[href="/dashboard"]')).toBeNull();
    const main = screen.getByRole('main');
    expect(within(main).getByRole('heading', { name: 'Billing' })).toBeTruthy();
    expect(
      main.lastElementChild?.contains(within(main).getByRole('button', { name: 'Sign out' })),
    ).toBe(true);
  });

  it('in the shell: Billing is a nav entry marked current', async () => {
    await renderBilling(true);
    const link = within(screen.getByRole('navigation')).getByRole('link', { name: 'Billing' });
    expect(link.getAttribute('aria-current')).toBe('page');
    expect(within(screen.getByRole('main')).getByRole('heading', { name: 'Billing' })).toBeTruthy();
  });
});

describe('billing messages', () => {
  const keys = (o: Record<string, unknown>, prefix = ''): string[] =>
    Object.entries(o).flatMap(([k, v]) =>
      typeof v === 'object' && v !== null
        ? keys(v as Record<string, unknown>, `${prefix}${k}.`)
        : [`${prefix}${k}`],
    );
  it('has the same keys in en and zh', () => {
    expect(keys(zh.billing).sort()).toEqual(keys(en.billing).sort());
  });
});
