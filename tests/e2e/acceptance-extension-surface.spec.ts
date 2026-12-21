// ACCEPTANCE RECORDING — MOTIR-8358 "the starter gains its extension surface".
//
// One paced journey across FOUR servers, because the app's shape is a property
// of each server's environment (playwright.acceptance.config.ts pins them):
//   primary  shell off, billing off, gateway stub + token   (shell-less app)
//   +1       shell on,  billing on                           (app shell + billing)
//   +3       shell on,  billing off                          (billing not available in the shell)
//   +2       shell off, billing on, gateway token blank      (billing by its own address, typed error)
//
// Every string asserted is read from messages/en.json by key.

import type { Page } from '@playwright/test';
import en from '../../messages/en.json';
import { test, expect } from './_helpers/acceptance-video';
import {
  GATEWAY_STUB_REPLY,
  GATEWAY_STUB_TOKEN,
  startGatewayStub,
  type GatewayStub,
} from './_helpers/gateway-stub';
import { CHAT_COMPLETIONS_PATH } from '../../lib/llm/client';

const PASSWORD = 'acceptance-password-123';
const EMAIL = `acceptance-surface-${Date.now()}@example.com`;
const FRAME_WIDTH = 1920;
const TOLERANCE = 24;
const SIGN_OUT_DELAY_MS = 800;

const { shell, common, billing } = { shell: en.shell, common: en.common, billing: en.billing };

let stub: GatewayStub;

test.beforeAll(async () => {
  stub = await startGatewayStub();
});

test.afterAll(async () => {
  await stub.close();
});

function origins(baseURL: string | undefined) {
  const base = new URL(baseURL ?? 'http://localhost:3200');
  const at = (offset: number) => `${base.protocol}//${base.hostname}:${Number(base.port) + offset}`;
  return { shellLess: at(0), shellBilling: at(1), shellLessBilling: at(2), shellNoBilling: at(3) };
}

async function signUp(page: Page, origin: string) {
  await page.goto(`${origin}/sign-up`);
  await page.getByPlaceholder('Email address').fill(EMAIL);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByPlaceholder('Create a password').fill(PASSWORD);
  await page.getByRole('button', { name: /^(Create account|Creating account…)$/ }).click();
  await page.waitForURL('**/dashboard');
}

async function signIn(page: Page, origin: string) {
  await page.goto(`${origin}/sign-in`);
  await page.getByPlaceholder('Email address').fill(EMAIL);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByPlaceholder('Password').fill(PASSWORD);
  await page.getByRole('button', { name: /^(Continue|Signing in…)$/ }).click();
  await page.waitForURL('**/dashboard');
}

/** Press Sign out, with the request held briefly so the pending state is on screen. */
async function signOut(page: Page, beat: () => Promise<void>) {
  await page.route('**/api/auth/sign-out', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, SIGN_OUT_DELAY_MS));
    await route.continue();
  });
  await page.getByRole('button', { name: common.signOut }).click();
  await expect(page.getByRole('button', { name: shell.signingOut })).toBeDisabled();
  await beat();
  await page.waitForURL('**/sign-in');
  await page.unroute('**/api/auth/sign-out');
}

async function expectNoChrome(page: Page) {
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await expect(page.getByRole('complementary')).toHaveCount(0);
  await expect(page.getByRole('banner')).toHaveCount(0);
  await expect(page.getByText(shell.brand, { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: shell.nav.menu })).toHaveCount(0);
  await expect(page.locator('a[href="/dashboard"]')).toHaveCount(0);
}

async function expectFullWidthMain(page: Page) {
  const box = await page.getByRole('main').boundingBox();
  expect(box?.x ?? 99).toBeLessThanOrEqual(TOLERANCE);
  expect(Math.abs((box?.width ?? 0) - FRAME_WIDTH)).toBeLessThanOrEqual(TOLERANCE);
}

async function expectEmailInOneStrong(page: Page) {
  await expect(page.locator('strong')).toHaveCount(1);
  await expect(page.locator('strong')).toHaveText(EMAIL);
}

/** Fulfil the checkout POST with a URL back on this origin, then press Start checkout. */
async function startStubbedCheckout(page: Page, origin: string, beat: () => Promise<void>) {
  await page.route('**/api/billing/checkout', (route) =>
    route.fulfill({ json: { url: `${origin}/billing?checkout=success` } }),
  );
  await page.getByRole('button', { name: billing.startCheckout }).click();
  await beat();
  await expect(page.getByText(billing.toast.success)).toBeVisible();
  await page.unroute('**/api/billing/checkout');
}

test('the starter extension surface: shell-less and shell shapes, billing off then on, gateway', async ({
  page,
  chapter,
  beat,
  acceptanceStory,
  baseURL,
}) => {
  test.setTimeout(600_000);
  acceptanceStory('MOTIR-8358');
  const o = origins(baseURL);

  await chapter('A one-destination app lands on a page with no shell', async () => {
    await signUp(page, o.shellLess);
    await expect(page.getByRole('heading', { level: 1, name: shell.landing.title })).toBeVisible();
    await expectEmailInOneStrong(page);
    await expect(page.getByText(shell.landing.section)).toBeVisible();
    await expect(page.getByText(shell.landing.extensionTitle)).toBeVisible();
    await expect(page.getByRole('button', { name: common.signOut })).toBeVisible();
    await expectNoChrome(page);
    await expectFullWidthMain(page);
    await beat();
  });

  await chapter(
    'Billing is off: the page says so and the checkout route is not there',
    async () => {
      await page.goto(`${o.shellLess}/billing`);
      await expect(page.getByText(billing.notAvailable.title)).toBeVisible();
      await expectNoChrome(page);
      const checkout = await page.request.post(`${o.shellLess}/api/billing/checkout`);
      expect(checkout.status()).toBe(404);
      await beat();
    },
  );

  await chapter('A model call goes through the gateway client to a local stub', async () => {
    const response = await page.goto(`${o.shellLess}/api/e2e-llm`);
    expect(await response?.json()).toEqual({ text: GATEWAY_STUB_REPLY });
    expect(stub.requests).toHaveLength(1);
    expect(stub.requests[0]).toMatchObject({
      method: 'POST',
      path: CHAT_COMPLETIONS_PATH,
      authorization: `Bearer ${GATEWAY_STUB_TOKEN}`,
    });
    await beat();
  });

  await chapter('Signing out of the shell-less app', async () => {
    await page.goto(`${o.shellLess}/dashboard`);
    await signOut(page, beat);
  });

  await chapter('An app with several destinations gets the app shell', async () => {
    await signIn(page, o.shellBilling);
    const nav = page.getByRole('navigation', { name: shell.nav.label });
    await expect(
      page.getByRole('complementary').getByText(shell.brand, { exact: true }),
    ).toBeVisible();
    await expect(nav.getByRole('link', { name: shell.nav.home })).toHaveAttribute(
      'href',
      '/dashboard',
    );
    await expect(nav.getByRole('link', { name: shell.nav.home })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(nav.getByRole('link', { name: shell.nav.billing })).toHaveAttribute(
      'href',
      '/billing',
    );
    await expect(
      page.getByRole('main').getByRole('heading', { name: shell.landing.title }),
    ).toBeVisible();
    await expectEmailInOneStrong(page);
    await expect(page.getByRole('button', { name: common.signOut })).toBeVisible();
    await beat();
  });

  await chapter('The shell follows the dark colour scheme', async () => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('navigation', { name: shell.nav.label })).toBeVisible();
    await expect(page.getByRole('button', { name: common.signOut })).toBeVisible();
    await page.emulateMedia({ colorScheme: 'light' });
    await beat();
  });

  await chapter(
    'Billing opens inside the shell and checkout returns with a success toast',
    async () => {
      await page.getByRole('link', { name: shell.nav.billing }).click();
      await page.waitForURL('**/billing');
      await expect(page.getByRole('navigation', { name: shell.nav.label })).toBeVisible();
      await expect(page.getByRole('button', { name: billing.startCheckout })).toBeVisible();
      await startStubbedCheckout(page, o.shellBilling, beat);
      await expect(page.getByRole('navigation', { name: shell.nav.label })).toBeVisible();
    },
  );

  await chapter('The gateway probe is closed on a server that does not enable it', async () => {
    const probe = await page.request.get(`${o.shellBilling}/api/e2e-llm`);
    expect(probe.status()).toBe(404);
    await signOut(page, beat);
  });

  await chapter(
    'With billing off, the shell has no Billing entry and the page says so',
    async () => {
      await signIn(page, o.shellNoBilling);
      const nav = page.getByRole('navigation', { name: shell.nav.label });
      await expect(nav.getByRole('link', { name: shell.nav.home })).toBeVisible();
      await expect(nav.getByRole('link', { name: shell.nav.billing })).toHaveCount(0);
      await expect(nav.getByRole('listitem')).toHaveCount(0);
      await page.goto(`${o.shellNoBilling}/billing`);
      await expect(page.getByText(billing.notAvailable.title)).toBeVisible();
      await expect(
        page.getByRole('complementary').getByText(shell.brand, { exact: true }),
      ).toBeVisible();
      await expect(nav).toBeVisible();
      const checkout = await page.request.post(`${o.shellNoBilling}/api/billing/checkout`);
      expect(checkout.status()).toBe(404);
      await beat();
      await page.goto(`${o.shellNoBilling}/dashboard`);
      await signOut(page, beat);
    },
  );

  await chapter('Turning billing on does not add chrome to the shell-less app', async () => {
    await signIn(page, o.shellLessBilling);
    await expectNoChrome(page);
    await expect(page.locator('a[href="/billing"]')).toHaveCount(0);
    await expectEmailInOneStrong(page);
    await expect(page.getByRole('button', { name: common.signOut })).toBeVisible();
    await beat();
  });

  await chapter(
    'Billing is reached by its own address and checkout works with no chrome',
    async () => {
      await page.goto(`${o.shellLessBilling}/billing`);
      await expectNoChrome(page);
      await expect(page.getByRole('button', { name: billing.startCheckout })).toBeVisible();
      await startStubbedCheckout(page, o.shellLessBilling, beat);
      await expectNoChrome(page);
    },
  );

  await chapter('A missing gateway token is a typed error, and no request leaves', async () => {
    const before = stub.requests.length;
    const response = await page.goto(`${o.shellLessBilling}/api/e2e-llm`);
    expect(await response?.json()).toEqual({
      error: { name: 'LlmGatewayConfigError', variable: 'LLM_GATEWAY_TOKEN' },
    });
    expect(stub.requests).toHaveLength(before);
    await beat();
  });

  await chapter('Signing out of the last server', async () => {
    await page.goto(`${o.shellLessBilling}/dashboard`);
    await signOut(page, beat);
  });
});
