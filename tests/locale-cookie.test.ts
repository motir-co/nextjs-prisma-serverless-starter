// The language choice is kept inside a frame on another site, as the sign-in
// cookies are; local development on plain http keeps SameSite=Lax (MOTIR-13326).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '@/lib/i18n/actions';
import type { Locale } from '@/lib/i18n/locales';

const { set } = vi.hoisted(() => ({ set: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: async () => ({ set }) }));

const oneYear = { path: '/', maxAge: 60 * 60 * 24 * 365 };

beforeEach(() => set.mockClear());
afterEach(() => vi.unstubAllEnvs());

describe('setLocale', () => {
  it('stores a cookie a cross-site frame keeps when the app is served over https', async () => {
    vi.stubEnv('BETTER_AUTH_URL', 'https://app.example.com');
    await setLocale('zh');
    expect(set).toHaveBeenCalledExactlyOnceWith('NEXT_LOCALE', 'zh', {
      ...oneYear,
      sameSite: 'none',
      secure: true,
      partitioned: true,
    });
  });

  it('stores a SameSite=Lax cookie on http://localhost', async () => {
    vi.stubEnv('BETTER_AUTH_URL', 'http://localhost:3000');
    await setLocale('zh');
    expect(set).toHaveBeenCalledExactlyOnceWith('NEXT_LOCALE', 'zh', {
      ...oneYear,
      sameSite: 'lax',
      secure: false,
    });
  });

  it('stores nothing for a language the app does not have', async () => {
    await setLocale('xx' as Locale);
    expect(set).not.toHaveBeenCalled();
  });
});
