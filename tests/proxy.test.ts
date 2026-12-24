// proxy.ts: the cross-site refusal, the sign-in gate and the frame policy, on
// every route (MOTIR-13312).
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { config, proxy } from '@/proxy';

const APP = 'https://app.example.com';

function send(path: string, method = 'GET', headers: Record<string, string> = {}) {
  return proxy(
    new NextRequest(`${APP}${path}`, { method, headers: { host: 'app.example.com', ...headers } }),
  );
}

/** NextResponse.next() marks a request that goes on to its route. */
const passed = (response: Response) => response.headers.get('x-middleware-next') === '1';

beforeEach(() => vi.stubEnv('BETTER_AUTH_URL', APP));
afterEach(() => vi.unstubAllEnvs());

describe('a state-changing request', () => {
  it.each([
    ['another site', { 'sec-fetch-site': 'cross-site', origin: 'https://evil.example' }],
    ['a sibling subdomain', { 'sec-fetch-site': 'same-site', origin: 'https://b.example.com' }],
    ['another site that hides its origin', { 'sec-fetch-site': 'cross-site' }],
    ['a sandboxed page', { 'sec-fetch-site': 'cross-site', origin: 'null' }],
    ['another site, in a browser without Fetch Metadata', { origin: 'https://evil.example' }],
    ['a sandboxed page, without Fetch Metadata', { origin: 'null' }],
  ])('from %s is refused on every route', async (_name, headers) => {
    for (const path of ['/dashboard', '/api/auth/sign-out', '/api/billing/portal', '/api/domain/x'])
      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'])
        expect(send(path, method, headers).status, `${method} ${path}`).toBe(403);
  });

  it.each([
    ['the app itself', { 'sec-fetch-site': 'same-origin', origin: APP }],
    ['the person, by reloading a form', { 'sec-fetch-site': 'none' }],
    ['the public address, at another host', { 'sec-fetch-site': 'cross-site', origin: APP }],
    ['the app, without Fetch Metadata', { origin: APP }],
    [
      'the app behind a host that rewrites Host',
      { origin: 'https://p.example', host: 'lambda.internal', 'x-forwarded-host': 'p.example' },
    ],
    ['a webhook, which is not a browser', {}],
  ])('from %s passes', (_name, headers) => {
    expect(passed(send('/api/billing/webhook', 'POST', headers))).toBe(true);
  });

  it('is refused from another site when the public address is not set', () => {
    vi.stubEnv('BETTER_AUTH_URL', undefined);
    const headers = { 'sec-fetch-site': 'cross-site', origin: 'https://evil.example' };
    expect(send('/api/domain/x', 'POST', headers).status).toBe(403);
    expect(passed(send('/api/domain/x', 'POST', { origin: APP }))).toBe(true);
  });
});

describe('the sign-in gate', () => {
  it.each(['/dashboard', '/dashboard/reports'])('sends a visitor from %s to sign in', (path) => {
    const location = new URL(send(path).headers.get('location')!);
    expect(location.pathname).toBe('/sign-in');
    expect(location.searchParams.get('next')).toBe(path);
  });

  it('lets a person with a session cookie in', () => {
    const cookie = '__Secure-app-auth.session_token=x';
    expect(passed(send('/dashboard', 'GET', { cookie }))).toBe(true);
  });

  it('leaves every other page open, also from another site', () => {
    for (const path of ['/', '/sign-in', '/dashboards', '/api/health'])
      expect(passed(send(path, 'GET', { 'sec-fetch-site': 'cross-site' })), path).toBe(true);
  });
});

describe('the frame policy', () => {
  const policy = (path: string) => send(path).headers.get('content-security-policy');

  it('names Motir on a page and on a redirect', () => {
    expect(policy('/sign-in')).toBe("frame-ancestors 'self' https://app.motir.co");
    expect(policy('/dashboard')).toBe("frame-ancestors 'self' https://app.motir.co");
  });

  it('takes the origins of APP_FRAME_ANCESTORS instead', () => {
    vi.stubEnv('APP_FRAME_ANCESTORS', ' https://motir.example https://b.example ');
    expect(policy('/')).toBe("frame-ancestors 'self' https://motir.example https://b.example");
    vi.stubEnv('APP_FRAME_ANCESTORS', ' ');
    expect(policy('/')).toBe("frame-ancestors 'self' https://app.motir.co");
  });
});

it('runs on every path except the build output', () => {
  const matches = (path: string) => new RegExp(`^${config.matcher[0]}$`).test(path);
  for (const path of ['/', '/sign-in', '/api/auth/sign-in/email', '/api/domain/x'])
    expect(matches(path), path).toBe(true);
  for (const path of ['/_next/static/a.js', '/_next/image', '/favicon.ico'])
    expect(matches(path), path).toBe(false);
});
