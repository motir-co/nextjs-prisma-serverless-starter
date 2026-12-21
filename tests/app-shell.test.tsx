// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider, createTranslator } from 'next-intl';
import en from '@/messages/en.json';
import zh from '@/messages/zh.json';

const navigation = vi.hoisted(() => ({
  pathname: '/dashboard',
  redirect: vi.fn((to: string) => {
    throw new Error(`NEXT_REDIRECT:${to}`);
  }),
  replace: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  usePathname: () => navigation.pathname,
  useRouter: () => ({ replace: navigation.replace, refresh: navigation.refresh }),
  redirect: navigation.redirect,
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const auth = vi.hoisted(() => ({
  getSession: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ getSession: auth.getSession }));
vi.mock('@/lib/auth/client', () => ({ signOut: auth.signOut }));
vi.mock('next-intl/server', () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: 'en', messages: en, namespace } as never),
}));

import AuthedLayout from '@/app/(authed)/layout';
import DashboardPage from '@/app/(authed)/dashboard/page';
import { AppShellNav } from '@/components/AppShellNav';

function withIntl(node: ReactNode) {
  return (
    <NextIntlClientProvider locale="en" messages={en}>
      {node}
    </NextIntlClientProvider>
  );
}

const session = { user: { email: 'ada@example.com' } };

async function renderLayout(env: Record<string, string | undefined>) {
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) vi.stubEnv(k, '');
    else vi.stubEnv(k, v);
  }
  const tree = await AuthedLayout({ children: <p>page content</p> });
  return render(withIntl(tree));
}

beforeEach(() => {
  navigation.pathname = '/dashboard';
  auth.getSession.mockResolvedValue(session);
  auth.signOut.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('the signed-in layout gate', () => {
  it.each([[{ APP_SHELL_ENABLED: 'true' }], [{ APP_SHELL_ENABLED: undefined }]])(
    'redirects to /sign-in without a session (%j)',
    async (env) => {
      auth.getSession.mockResolvedValue(null);
      for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v ?? '');
      await expect(AuthedLayout({ children: null })).rejects.toThrow('NEXT_REDIRECT:/sign-in');
      expect(navigation.redirect).toHaveBeenCalledWith('/sign-in');
    },
  );
});

describe('the shell-less frame (APP_SHELL_ENABLED not true)', () => {
  it.each([undefined, 'false', '1', 'TRUE'])('has no chrome for %j', async (flag) => {
    const { container } = await renderLayout({ APP_SHELL_ENABLED: flag, BILLING_ENABLED: 'true' });
    expect(container.querySelector('aside')).toBeNull();
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryByRole('banner')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Menu' })).toBeNull();
    expect(screen.queryByText('App')).toBeNull();
    expect(screen.queryByText('Billing')).toBeNull();
    const main = screen.getByRole('main');
    expect(main.parentElement?.tagName).toBe('DIV');
    expect(main.previousElementSibling).toBeNull();
    expect(main.className).toContain('w-full');
    expect(within(main).getByText('page content')).toBeTruthy();
  });

  it('ends the page content with the sign-out control', async () => {
    await renderLayout({ APP_SHELL_ENABLED: undefined });
    const main = screen.getByRole('main');
    const signOut = within(main).getByRole('button', { name: 'Sign out' });
    expect(main.lastElementChild?.contains(signOut)).toBe(true);
  });
});

describe('the landing', () => {
  it('shows the welcome, the email in one strong element and the extension area', async () => {
    const page = await DashboardPage();
    const { container } = render(withIntl(page));
    expect(screen.getByRole('heading', { level: 1, name: 'Welcome' })).toBeTruthy();
    const strongs = container.querySelectorAll('strong');
    expect(strongs).toHaveLength(1);
    expect(strongs[0]?.textContent).toBe('ada@example.com');
    expect(screen.getByText('Your app')).toBeTruthy();
    expect(screen.getByText('Your screens appear here')).toBeTruthy();
    expect(container.querySelector('main')).toBeNull();
    expect(container.querySelector('pre')).toBeNull();
    expect(container.querySelector('[style]')).toBeNull();
  });

  it('renders with an empty email when there is no session', async () => {
    auth.getSession.mockResolvedValue(null);
    const { container } = render(withIntl(await DashboardPage()));
    expect(container.querySelector('strong')?.textContent).toBe('');
  });
});

describe('the app shell (APP_SHELL_ENABLED=true)', () => {
  it('renders the brand, navigation, email, sign-out and a main landmark', async () => {
    await renderLayout({ APP_SHELL_ENABLED: 'true', BILLING_ENABLED: undefined });
    const nav = screen.getByRole('navigation', { name: 'Main navigation' });
    expect(within(nav).getByRole('link', { name: 'Home' }).getAttribute('href')).toBe('/dashboard');
    expect(within(nav).queryByRole('link', { name: 'Billing' })).toBeNull();
    expect(screen.getAllByText('App').length).toBeGreaterThan(0);
    expect(screen.getByText('ada@example.com')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
    expect(within(screen.getByRole('main')).getByText('page content')).toBeTruthy();
  });

  it('adds the Billing link only when billing is enabled', async () => {
    await renderLayout({ APP_SHELL_ENABLED: 'true', BILLING_ENABLED: 'true' });
    const nav = screen.getByRole('navigation', { name: 'Main navigation' });
    expect(within(nav).getByRole('link', { name: 'Billing' }).getAttribute('href')).toBe(
      '/billing',
    );
  });

  it('marks the item matching the path as the current page', () => {
    navigation.pathname = '/billing';
    render(
      withIntl(
        <AppShellNav email="ada@example.com" billingEnabled>
          x
        </AppShellNav>,
      ),
    );
    expect(screen.getByRole('link', { name: 'Billing' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Home' }).getAttribute('aria-current')).toBeNull();
  });

  it('opens the navigation in place of the content from the Menu control', () => {
    render(
      withIntl(
        <AppShellNav email="ada@example.com" billingEnabled={false}>
          <p>page content</p>
        </AppShellNav>,
      ),
    );
    const menu = screen.getByRole('button', { name: 'Menu' });
    expect(menu.getAttribute('aria-expanded')).toBe('false');
    const aside = document.getElementById('app-shell-sidebar') as HTMLElement;
    const main = screen.getByRole('main', { hidden: true });
    expect(aside.className).toContain('hidden');
    expect(main.className).toContain('flex');
    fireEvent.click(menu);
    expect(menu.getAttribute('aria-expanded')).toBe('true');
    expect(aside.className).not.toMatch(/(^| )hidden( |$)/);
    expect(main.className).toMatch(/(^| )hidden( |$)/);
    fireEvent.click(screen.getByRole('link', { name: 'Home' }));
    expect(menu.getAttribute('aria-expanded')).toBe('false');
  });
});

describe('the sign-out control', () => {
  it('is pending and disabled while it runs, then lands on /sign-in', async () => {
    let finish: () => void = () => {};
    auth.signOut.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
    await renderLayout({ APP_SHELL_ENABLED: undefined });
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    const pending = await screen.findByRole('button', { name: /Signing out/ });
    expect((pending as HTMLButtonElement).disabled).toBe(true);
    finish();
    await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith('/sign-in'));
    expect(navigation.refresh).toHaveBeenCalled();
  });

  it('returns to the idle state when sign-out fails', async () => {
    auth.signOut.mockRejectedValue(new Error('network'));
    await renderLayout({ APP_SHELL_ENABLED: undefined });
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => {
      const button = screen.getByRole('button', { name: 'Sign out' }) as HTMLButtonElement;
      expect(button.disabled).toBe(false);
    });
    expect(navigation.replace).not.toHaveBeenCalled();
  });
});

describe('the message catalogues', () => {
  function keys(value: unknown, prefix = ''): string[] {
    if (typeof value !== 'object' || value === null) return [prefix];
    return Object.entries(value).flatMap(([k, v]) => keys(v, prefix ? `${prefix}.${k}` : k));
  }

  it('carry the same shell key set and the shared sign-out label', () => {
    expect(keys(zh.shell).sort()).toEqual(keys(en.shell).sort());
    expect(keys(en.shell).length).toBeGreaterThan(0);
    expect(en.common.signOut).toBeTruthy();
    expect(zh.common.signOut).toBeTruthy();
  });

  it('no longer carry the smoke route namespace', () => {
    expect('dashboard' in en).toBe(false);
    expect('dashboard' in zh).toBe(false);
  });
});
