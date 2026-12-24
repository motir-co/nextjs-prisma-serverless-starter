// @vitest-environment jsdom
import { execFileSync } from 'node:child_process';
import type { ReactNode } from 'react';
import Stripe from 'stripe';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider, createTranslator } from 'next-intl';
import en from '@/messages/en.json';
import { db } from '@/lib/db';
import { truncateBillingTables } from './helpers/db';

const navigation = vi.hoisted(() => ({
  pathname: '/dashboard',
  redirect: vi.fn((to: string) => {
    throw new Error(`NEXT_REDIRECT:${to}`);
  }),
}));
vi.mock('next/navigation', () => ({
  usePathname: () => navigation.pathname,
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
  redirect: navigation.redirect,
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('server-only', () => ({}));
const auth = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock('@/lib/auth', () => ({ getSession: auth.getSession }));
vi.mock('@/lib/auth/client', () => ({ signOut: vi.fn() }));
vi.mock('next-intl/server', () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: 'en', messages: en, namespace } as never),
}));
const stripeClient = vi.hoisted(() => ({ getStripe: vi.fn() }));
vi.mock('@/lib/billing/stripe', () => ({ getStripe: stripeClient.getStripe }));

import AuthedLayout from '@/app/(authed)/layout';
import BillingPage from '@/app/(authed)/billing/page';
import DashboardPage from '@/app/(authed)/dashboard/page';
import { isAppShellEnabled, isBillingEnabled } from '@/lib/app-shell/flags';
import { ToastProvider } from '@/components/ui';
import { POST as checkout } from '@/app/api/billing/checkout/route';
import { POST as portal } from '@/app/api/billing/portal/route';
import { POST as webhook } from '@/app/api/billing/webhook/route';

const intl = (node: ReactNode) => (
  <NextIntlClientProvider locale="en" messages={en}>
    <ToastProvider>{node}</ToastProvider>
  </NextIntlClientProvider>
);

type Flags = { shell?: string; billing?: string };

function setFlags({ shell, billing }: Flags) {
  vi.stubEnv('APP_SHELL_ENABLED', shell ?? '');
  vi.stubEnv('BILLING_ENABLED', billing ?? '');
}

async function renderIn(page: () => Promise<ReactNode>, flags: Flags) {
  setFlags(flags);
  return render(intl(await AuthedLayout({ children: await page() })));
}

const landing = () => DashboardPage();
const billingPage = () => BillingPage({ searchParams: Promise.resolve({}) });

function expectNoChrome(container: HTMLElement) {
  expect(container.querySelector('aside')).toBeNull();
  expect(screen.queryByRole('navigation')).toBeNull();
  expect(screen.queryByRole('banner')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Menu' })).toBeNull();
  expect(screen.queryByText('App')).toBeNull();
  expect(container.querySelector('a[href="/dashboard"]')).toBeNull();
  const main = screen.getByRole('main');
  expect(main.previousElementSibling).toBeNull();
}

beforeEach(() => {
  navigation.pathname = '/dashboard';
  auth.getSession.mockResolvedValue({ user: { id: 'u1', email: 'ada@example.com' } });
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

afterAll(async () => {
  await db.$disconnect();
});

describe('one reader for both flags', () => {
  it.each(['APP_SHELL_ENABLED', 'BILLING_ENABLED'])(
    '%s is read only in lib/app-shell/flags.ts',
    (name) => {
      let hits: string[] = [];
      try {
        const out = execFileSync(
          'git',
          [
            'grep',
            '-nE',
            `(process\\.env|env)(\\.|\\[['"])${name}`,
            '--',
            'app',
            'components',
            'lib',
            'features',
            'prisma',
          ],
          { cwd: process.cwd(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
        );
        hits = out.split('\n').filter(Boolean);
      } catch (error) {
        // git grep exits 1 when nothing matches.
        if ((error as { status?: number }).status !== 1) throw error;
      }
      expect(hits.every((line) => line.startsWith('lib/app-shell/flags.ts:'))).toBe(true);
      expect(hits.length).toBeGreaterThan(0);
    },
  );

  it.each([
    [{}, false],
    [{ APP_SHELL_ENABLED: '' }, false],
    [{ APP_SHELL_ENABLED: 'false' }, false],
    [{ APP_SHELL_ENABLED: 'TRUE' }, false],
    [{ APP_SHELL_ENABLED: '1' }, false],
    [{ APP_SHELL_ENABLED: 'yes' }, false],
    [{ APP_SHELL_ENABLED: 'true' }, true],
    [{ APP_SHELL_ENABLED: 'true', BILLING_ENABLED: 'false' }, true],
    [{ BILLING_ENABLED: 'true' }, false],
  ])('isAppShellEnabled(%j) is %s', (env, expected) => {
    expect(isAppShellEnabled(env)).toBe(expected);
  });

  it.each([
    [{}, false],
    [{ BILLING_ENABLED: '' }, false],
    [{ BILLING_ENABLED: 'false' }, false],
    [{ BILLING_ENABLED: 'TRUE' }, false],
    [{ BILLING_ENABLED: '1' }, false],
    [{ BILLING_ENABLED: 'yes' }, false],
    [{ BILLING_ENABLED: 'true' }, true],
    [{ BILLING_ENABLED: 'true', APP_SHELL_ENABLED: 'false' }, true],
    [{ APP_SHELL_ENABLED: 'true' }, false],
  ])('isBillingEnabled(%j) is %s', (env, expected) => {
    expect(isBillingEnabled(env)).toBe(expected);
  });
});

describe('the shell-less shape', () => {
  it.each([undefined, 'false', 'TRUE', '1'])(
    'draws the landing with no chrome when the shell flag is %j',
    async (shell) => {
      const { container } = await renderIn(landing, { shell });
      expectNoChrome(container);
      expect(screen.getByRole('heading', { level: 1, name: 'Welcome' })).toBeTruthy();
      const strongs = container.querySelectorAll('strong');
      expect(strongs).toHaveLength(1);
      expect(strongs[0]?.textContent).toBe('ada@example.com');
      const main = screen.getByRole('main');
      expect(
        main.lastElementChild?.contains(within(main).getByRole('button', { name: 'Sign out' })),
      ).toBe(true);
    },
  );

  it('draws the same landing whether billing is off or on', async () => {
    const off = await renderIn(landing, { billing: undefined });
    const offHtml = off.container.innerHTML;
    cleanup();
    const on = await renderIn(landing, { billing: 'true' });
    expect(on.container.innerHTML).toBe(offHtml);
    expect(on.container.querySelector('a[href="/billing"]')).toBeNull();
  });

  it('shows the not-available state with no chrome when billing is off', async () => {
    const { container } = await renderIn(billingPage, {});
    expectNoChrome(container);
    expect(screen.getByText("Billing isn't available")).toBeTruthy();
  });

  it.each([
    ['none', { state: 'none', currentPeriodEnd: null }, 'Start checkout'],
    [
      'active',
      { state: 'active', currentPeriodEnd: new Date('2027-01-15T00:00:00Z') },
      'Manage billing',
    ],
  ])(
    'shows the billing panel directly on the page in the %s state',
    async (_name, snapshot, button) => {
      const status = await import('@/lib/billing/status');
      vi.spyOn(status, 'getBillingState').mockResolvedValue(snapshot as never);
      const { container } = await renderIn(billingPage, { billing: 'true' });
      expectNoChrome(container);
      expect(within(screen.getByRole('main')).getByRole('button', { name: button })).toBeTruthy();
      vi.restoreAllMocks();
    },
  );
});

describe('the shell shape', () => {
  it('has a Home link and no billing link while billing is off', async () => {
    const { container } = await renderIn(landing, { shell: 'true' });
    const nav = screen.getByRole('navigation');
    expect(within(nav).getByRole('link', { name: 'Home' }).getAttribute('href')).toBe('/dashboard');
    expect(container.querySelector('a[href="/billing"]')).toBeNull();
    expect(nav.querySelectorAll('li:empty')).toHaveLength(0);
    expect(within(screen.getByRole('complementary')).getByText('ada@example.com')).toBeTruthy();
    expect(within(container).getByRole('button', { name: 'Sign out' })).toBeTruthy();
    expect(within(screen.getByRole('main')).getByRole('heading', { name: 'Welcome' })).toBeTruthy();
  });

  it('has exactly one billing link, current on /billing, when billing is on', async () => {
    navigation.pathname = '/billing';
    const { container } = await renderIn(billingPage, { shell: 'true', billing: 'true' });
    const links = container.querySelectorAll('a[href="/billing"]');
    expect(links).toHaveLength(1);
    expect(links[0]?.getAttribute('aria-current')).toBe('page');
    expect(within(screen.getByRole('main')).getByRole('heading', { name: 'Billing' })).toBeTruthy();
  });
});

describe('the gate', () => {
  it.each([[{ shell: 'true' }], [{}]])(
    'sends a signed-out visitor to /sign-in (%j)',
    async (flags) => {
      auth.getSession.mockResolvedValue(null);
      setFlags(flags);
      await expect(AuthedLayout({ children: null })).rejects.toThrow('NEXT_REDIRECT:/sign-in');
    },
  );

  it('keeps billing under the same route group as the layout', async () => {
    const out = execFileSync(
      'git',
      ['ls-files', 'app/(authed)/layout.tsx', 'app/(authed)/billing/page.tsx'],
      {
        encoding: 'utf8',
      },
    );
    expect(out.trim().split('\n')).toHaveLength(2);
    const proxy = await import('node:fs').then((fs) => fs.readFileSync('proxy.ts', 'utf8'));
    expect(proxy).toContain("protectedPaths = ['/dashboard']");
  });
});

describe('the billing handlers', () => {
  const post = () => new Request('http://x/api/billing/webhook', { method: 'POST', body: '{}' });

  it('imports every billing module with billing off and no Stripe variable', async () => {
    setFlags({});
    const modules = [
      import('@/lib/billing/config'),
      import('@/lib/billing/errors'),
      import('@/lib/billing/status'),
      import('@/lib/billing/webhook'),
      import('@/lib/billing/session'),
    ];
    await expect(Promise.all(modules)).resolves.toHaveLength(5);
    expect(stripeClient.getStripe).not.toHaveBeenCalled();
  });

  it.each([undefined, 'false'])(
    'answers 404 on all three routes with the flag %j',
    async (flag) => {
      setFlags({ billing: flag });
      expect((await checkout()).status).toBe(404);
      expect((await portal()).status).toBe(404);
      expect((await webhook(post())).status).toBe(404);
      expect(stripeClient.getStripe).not.toHaveBeenCalled();
    },
  );

  describe('with billing on and no session', () => {
    beforeEach(async () => {
      await truncateBillingTables();
      setFlags({ billing: 'true' });
      vi.stubEnv('STRIPE_SECRET_KEY', 'sk_placeholder_for_signing_only');
      vi.stubEnv('STRIPE_WEBHOOK_SECRET', 'whsec_seam');
      vi.stubEnv('STRIPE_PRICE_ID', 'price_seam');
      auth.getSession.mockResolvedValue(null);
      stripeClient.getStripe.mockReturnValue(new Stripe('sk_placeholder_for_signing_only'));
    });

    it('answers 401 on checkout and portal', async () => {
      expect((await checkout()).status).toBe(401);
      expect((await portal()).status).toBe(401);
    });

    it.each([[null], ['t=1,v1=deadbeef']])(
      'answers 400 on the webhook for signature %j and writes no row',
      async (signature) => {
        const request = new Request('http://x/api/billing/webhook', {
          method: 'POST',
          body: '{"type":"customer.subscription.updated"}',
          headers: signature ? { 'stripe-signature': signature } : {},
        });
        expect((await webhook(request)).status).toBe(400);
        expect(await db.billingSubscription.count()).toBe(0);
      },
    );
  });
});
