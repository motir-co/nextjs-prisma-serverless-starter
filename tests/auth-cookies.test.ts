// The cookies Better-Auth sets on a deployed app work inside a frame on another
// site; local development on plain http keeps SameSite=Lax (MOTIR-13312).
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authCookieAttributes, authCookiePrefix } from '@/lib/auth/cookies';
import { db } from '@/lib/db';
import { truncateAuthTables } from './helpers/db';

const APP = 'https://app.example.com';
const framed = { httpOnly: true, sameSite: 'none', secure: true, partitioned: true };
const local = { httpOnly: true, sameSite: 'lax', secure: false };

beforeEach(async () => {
  vi.resetModules();
  await truncateAuthTables();
});
afterEach(() => vi.unstubAllEnvs());
afterAll(() => db.$disconnect());

describe('authCookieAttributes', () => {
  it.each([
    ['production', APP, framed, 'app-auth'],
    // Production with the address left unset is still served over https.
    ['production', undefined, framed, 'app-auth'],
    // A preview or a tunnel: https without NODE_ENV=production.
    ['development', APP, framed, 'app-auth'],
    ['development', 'http://localhost:3000', local, 'better-auth'],
    ['development', undefined, local, 'better-auth'],
  ])('NODE_ENV=%s, BETTER_AUTH_URL=%s', (nodeEnv, url, attributes, prefix) => {
    vi.stubEnv('NODE_ENV', nodeEnv);
    vi.stubEnv('BETTER_AUTH_URL', url);
    expect(authCookieAttributes()).toEqual(attributes);
    expect(authCookiePrefix()).toBe(prefix);
  });
});

/** Signs a new person up and answers the Set-Cookie lines. */
async function cookiesOfSignUp(url: string): Promise<string[]> {
  vi.stubEnv('BETTER_AUTH_URL', url);
  const { auth } = await import('@/lib/auth');
  const response = await auth.handler(
    new Request(`${url}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: url },
      body: JSON.stringify({ email: 'a@example.com', password: 'cookie-password-1', name: 'A' }),
    }),
  );
  expect(response.status).toBe(200);
  return response.headers.getSetCookie();
}

describe('the cookies Better-Auth answers with', () => {
  it('are usable in a frame when the app is deployed over https', async () => {
    const cookies = await cookiesOfSignUp(APP);
    const session = cookies.find((c) => c.startsWith('__Secure-app-auth.session_token='));
    expect(session).toBeDefined();
    for (const cookie of cookies) {
      expect(cookie).toMatch(/SameSite=None/i);
      expect(cookie).toMatch(/; Secure/);
      expect(cookie).toMatch(/; Partitioned/);
      expect(cookie).toMatch(/; HttpOnly/);
    }
  });

  it('stay SameSite=Lax on http://localhost', async () => {
    const cookies = await cookiesOfSignUp('http://localhost:3000');
    const session = cookies.find((c) => c.startsWith('better-auth.session_token='));
    expect(session).toMatch(/SameSite=Lax/i);
    expect(session).not.toMatch(/Partitioned|Secure/);
  });
});
