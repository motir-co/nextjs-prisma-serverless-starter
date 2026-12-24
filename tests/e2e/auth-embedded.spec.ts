// E2E: signing in to the app (MOTIR-13312) and choosing its language
// (MOTIR-13326) while it is shown inside a frame on another site, which is how
// Motir shows an app it built.
//
// The app is served over HTTPS here, on its own site, by the front in
// _helpers/embedded-app.ts. The other auth specs run on http://localhost and
// never leave one site, so they cannot see a cookie the browser drops.

import { writeFile } from 'node:fs/promises';
import { expect, test, type Frame, type Page } from '@playwright/test';
import { resetDatabase, db } from './_helpers/db-reset';
import {
  APP_ORIGIN,
  APP_SERVER_URL,
  EVIL_ORIGIN,
  MOTIR_ORIGIN,
  startEmbeddedFront,
  type EmbeddedFront,
} from './_helpers/embedded-app';

const EMAIL = 'framed-e2e@example.com';
const PASSWORD = 'framed-password-123';
const TEST_USER_PATH =
  process.env['E2E_TEST_OAUTH_USER_PATH'] ?? '/tmp/starter-test-oauth-user.json';

test.use({ ignoreHTTPSErrors: true });

let front: EmbeddedFront;

test.beforeAll(async () => {
  front = await startEmbeddedFront();
});

test.beforeEach(async ({ request }) => {
  await resetDatabase();
  front.seen.length = 0;
  // The account exists already; no browser page holds a session for it. Asked of
  // the dev server itself: only a browser resolves the `*.localhost` names.
  const created = await request.post(`${APP_SERVER_URL}/api/auth/sign-up/email`, {
    headers: { origin: APP_ORIGIN },
    data: { email: EMAIL, password: PASSWORD, name: 'Framed' },
  });
  expect(created.status()).toBe(200);
});

test.afterAll(async () => {
  await front.close();
  await db.$disconnect();
});

/** Opens Motir's page and answers the frame the app is in. */
async function openInMotir(page: Page, path: string): Promise<Frame> {
  await page.goto(`${MOTIR_ORIGIN}/?target=${encodeURIComponent(path)}`);
  const frame = page.frame({ name: 'app' });
  expect(frame).not.toBeNull();
  return frame!;
}

async function signIn(app: Page | Frame): Promise<void> {
  await app.getByPlaceholder('Email address').fill(EMAIL);
  await app.getByRole('button', { name: 'Continue', exact: true }).click();
  await app.getByPlaceholder('Password').fill(PASSWORD);
  await app.getByRole('button', { name: /^(Continue|Signing in…)$/ }).click();
}

async function expectSignedIn(app: Page | Frame): Promise<void> {
  await app.waitForURL('**/dashboard', { timeout: 15_000 });
  await expect(app.locator('strong').getByText(EMAIL)).toBeVisible();
}

/** Picks a language, and expects the page to be in it now and after a reload. */
async function chooseLanguage(app: Page | Frame, from: string, to: string): Promise<void> {
  await expect(app.locator('html')).toHaveAttribute('lang', from);
  await app.getByRole('combobox', { name: 'Language' }).selectOption(to);
  await expect(app.locator('html')).toHaveAttribute('lang', to);
  await app.evaluate(() => window.location.reload());
  await app.waitForLoadState();
  await expect(app.locator('html')).toHaveAttribute('lang', to);
}

test('signs in inside a cross-site frame, survives a reload, and signs out', async ({ page }) => {
  const app = await openInMotir(page, '/sign-in');
  await signIn(app);
  await expectSignedIn(app);

  await app.evaluate(() => window.location.reload());
  await app.waitForLoadState();
  await expectSignedIn(app);

  // Motir's Reload mounts the frame again from its address.
  const again = await openInMotir(page, '/dashboard');
  await expectSignedIn(again);

  await again.getByRole('button', { name: 'Sign out' }).click();
  await again.waitForURL('**/sign-in');
  const signedOut = await openInMotir(page, '/dashboard');
  await signedOut.waitForURL(/\/sign-in/);
});

test('signs in when the same app is opened in its own tab', async ({ page }) => {
  await page.goto(`${APP_ORIGIN}/sign-in`);
  await signIn(page);
  await expectSignedIn(page);
  await page.reload();
  await expectSignedIn(page);
});

test('refuses a state-changing request another site sends with the session', async ({ page }) => {
  await page.goto(`${APP_ORIGIN}/sign-in`);
  await signIn(page);
  await expectSignedIn(page);

  for (const target of ['/api/billing/checkout', '/api/auth/sign-out', '/dashboard']) {
    front.seen.length = 0;
    await page.goto(`${EVIL_ORIGIN}/?target=${encodeURIComponent(target)}`);
    const answered = page.waitForResponse((r) => r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Win a prize' }).click();
    expect((await answered).status(), target).toBe(403);
    // The refusal is what protects the person: the session did ride along.
    const attack = front.seen.find((r) => r.method === 'POST');
    expect(attack?.cookie, target).toContain('session_token');
  }

  await page.goto(`${APP_ORIGIN}/dashboard`);
  await expectSignedIn(page);
});

test('only Motir may frame the app', async ({ page }) => {
  await page.goto(`${EVIL_ORIGIN}/frame?target=/sign-in`);
  await expect.poll(() => page.frame({ name: 'app' })?.url()).toMatch(/^chrome-error:/);

  const app = await openInMotir(page, '/sign-in');
  await expect(app.getByPlaceholder('Email address')).toBeVisible();
});

test('Google sign-in leaves the frame for a tab of its own, and completes there', async ({
  page,
  context,
}) => {
  await writeFile(
    TEST_USER_PATH,
    JSON.stringify({ sub: 'framed-sub', email: EMAIL, name: 'Framed', emailVerified: true }),
    'utf8',
  );
  await context.route('**/accounts.google.com/**', async (route) => {
    const asked = new URL(route.request().url());
    const callback = new URL(asked.searchParams.get('redirect_uri')!);
    callback.searchParams.set('code', 'mock-auth-code');
    callback.searchParams.set('state', asked.searchParams.get('state')!);
    await route.fulfill({ status: 302, headers: { location: callback.toString() }, body: '' });
  });

  const app = await openInMotir(page, '/sign-in');
  const opened = context.waitForEvent('page');
  await app.getByRole('button', { name: 'Continue with Google' }).click();
  const tab = await opened;
  await tab.waitForURL(`${APP_ORIGIN}/sign-in`);
  // The frame stays usable.
  await expect(app.getByRole('button', { name: 'Continue with Google' })).toBeEnabled();

  await tab.getByRole('button', { name: 'Continue with Google' }).click();
  await expectSignedIn(tab);
});

test('keeps the language chosen inside a cross-site frame', async ({ page }) => {
  const app = await openInMotir(page, '/');
  await chooseLanguage(app, 'en', 'zh');

  // Motir's Reload mounts the frame again from its address.
  const again = await openInMotir(page, '/');
  await chooseLanguage(again, 'zh', 'en');
});

test('keeps the language chosen in its own tab, over a choice an older version stored', async ({
  page,
  context,
}) => {
  // The unpartitioned cookie stays in the browser beside the partitioned one.
  await context.addCookies([
    { name: 'NEXT_LOCALE', value: 'zh', url: APP_ORIGIN, sameSite: 'Lax' },
  ]);
  await page.goto(APP_ORIGIN);
  await chooseLanguage(page, 'zh', 'en');
  await chooseLanguage(page, 'en', 'zh');
});

test('keeps the language chosen on http://localhost', async ({ page }) => {
  await page.goto('/');
  await chooseLanguage(page, 'en', 'zh');
});
