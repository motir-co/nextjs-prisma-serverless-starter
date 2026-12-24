// E2E: the billing buttons, with the app in a frame and in its own tab.
//
// Motir shows a built app inside a frame, and Stripe refuses to be shown in one
// (MOTIR-13327). Whether a tab may open, and whether it may still be sent on
// after a request has answered, are the browser's rules, so this runs in one.
//
// Stripe and the app's two billing endpoints are answered here: no Stripe key.

import { expect, test, type Page } from '@playwright/test';
import { truncateBillingTables } from '@/tests/helpers/db';
import { resetDatabase, db } from './_helpers/db-reset';

const STRIPE_URL = 'https://checkout.stripe.com/c/pay/e2e';
const FRAME_PATH = '/e2e-framed-app';
/** The sandbox Motir's app page puts on the frame (motir-core, `AppFrame.tsx`). */
const MOTIR_SANDBOX =
  'allow-scripts allow-same-origin allow-forms allow-modals allow-downloads allow-popups allow-popups-to-escape-sandbox';

/** A page around the app. On the app's own origin, so its session comes along. */
const FRAME_PAGE = `<!doctype html><title>framed</title><iframe name="app" src="/billing" sandbox="${MOTIR_SANDBOX}" width="900" height="600"></iframe>`;

async function signUp(page: Page): Promise<void> {
  await page.goto('/sign-up');
  await page.getByPlaceholder('Email address').fill('e2e-billing@example.com');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByPlaceholder('Create a password').fill('original-password-123');
  await page.getByRole('button', { name: /^(Create account|Creating account…)$/ }).click();
  await page.waitForURL('**/dashboard');
}

test.beforeEach(async ({ context, page }) => {
  await resetDatabase();
  await truncateBillingTables();
  await context.route(`**${FRAME_PATH}`, (route) =>
    route.fulfill({ contentType: 'text/html', body: FRAME_PAGE }),
  );
  await context.route('https://checkout.stripe.com/**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      headers: { 'content-security-policy': "frame-ancestors 'none'" },
      body: `<!doctype html><title>Stripe</title><p>opener: <script>document.write(String(window.opener))</script></p>`,
    }),
  );
  await signUp(page);
});

test.afterAll(async () => {
  await db.$disconnect();
});

const BUTTONS = [
  { state: 'none', button: 'Start checkout', endpoint: 'checkout' },
  { state: 'active', button: 'Manage billing', endpoint: 'portal' },
] as const;

for (const { state, button, endpoint } of BUTTONS) {
  test(`${button} opens Stripe in a new tab from a frame, and in the same tab from the app's own`, async ({
    context,
    page,
  }) => {
    if (state === 'active') {
      const user = await db.user.findFirstOrThrow();
      await db.billingSubscription.create({
        data: { userId: user.id, stripeCustomerId: 'cus_e2e', status: 'active' },
      });
    }
    await context.route(`**/api/billing/${endpoint}`, (route) =>
      route.fulfill({ json: { url: STRIPE_URL } }),
    );

    await page.goto(FRAME_PATH);
    const app = page.frameLocator('iframe');
    const opened = context.waitForEvent('page');
    await app.getByRole('button', { name: button }).click();
    const stripe = await opened;
    await stripe.waitForURL(STRIPE_URL);
    await expect(stripe.getByText('opener: null')).toBeVisible();
    await expect(app.getByRole('button', { name: button })).toBeEnabled();
    expect(page.frame('app')?.url()).toMatch(/\/billing$/);
    await stripe.close();

    await page.goto('/billing');
    await page.getByRole('button', { name: button }).click();
    await page.waitForURL(STRIPE_URL);
    expect(context.pages()).toHaveLength(1);
  });
}
