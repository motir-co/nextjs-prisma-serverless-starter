import { defineConfig, devices } from '@playwright/test';
import path from 'node:path';
import { config as loadEnv } from 'dotenv';
import { GATEWAY_STUB_PORT, GATEWAY_STUB_TOKEN } from './tests/e2e/_helpers/gateway-stub';

// The ACCEPTANCE lane (MOTIR-1941; ported from motir-core's MOTIR-1632 /
// MOTIR-1700 lane, already carrying MOTIR-1937's scoping).
//
// The main suite (playwright.config.ts) records `video: 'retain-on-failure'` —
// a clip only when a test FAILS. Story acceptance needs the opposite: a clip of
// the GREEN run, published as the story's acceptance receipt for a human to
// watch and approve. So acceptance specs run in their OWN lane with
// `video: 'on'` + `trace: 'on'`, and the main lane is left untouched.
//
// `testMatch` is `acceptance*.spec.ts`; the main config `testIgnore`s the same
// pattern, so an acceptance spec never runs twice (once unrecorded).
//
// ⚠️ WHO PUBLISHES — CHANGED 2026-09-01 (MOTIR-4097, following motir-core's
// MOTIR-4096). This lane's `outputDir` used to be read by a vendored CI uploader
// (`scripts/upload-acceptance-video.mjs`), which POSTed the video + trace +
// chapters to Motir. That uploader is RETIRED: the receipt is published by the
// AGENT, over the Motir MCP surface, and the lane's job now ends at the
// Playwright report artifact the clips and sidecars land in.
// What is unchanged is the PRODUCTION side, and it is what this config still
// owes: each spec declares its target story via the `acceptanceStory()` helper →
// `acceptance-story.json` sidecar, and `chapter()` writes `chapters.json` beside
// it, so whoever publishes can resolve a recording to its story. A failing run
// leaves no video — a red acceptance E2E still produces no receipt.

loadEnv();

// A SEPARATE default port from the main lane (3000) so both can run
// concurrently and a stray sibling server is never reused here.
const USING_CUSTOM_ORIGIN = Boolean(process.env['E2E_BASE_URL']) || Boolean(process.env['PORT']);
const BASE_URL = process.env['E2E_BASE_URL'] ?? `http://localhost:${process.env['PORT'] ?? '3200'}`;
const PORT = new URL(BASE_URL).port || '3200';

// THE ACCEPTANCE FRAME — every receipt is recorded at ONE size, and the page is
// that size from the first frame to the last. It is both the viewport and the
// video size below, so a clip is never a scaled copy of a differently-sized page
// (Motir records every acceptance video at 1920×1080, MOTIR-11471). A spec never
// resizes it — no `page.setViewportSize`, no `test.use({ viewport })`, no
// `newContext({ viewport })` — and a responsive check belongs in a main-lane
// spec. `tests/ci-acceptance-lane.test.ts` holds all of that.
const ACCEPTANCE_FRAME = { width: 1920, height: 1080 } as const;

// FOUR SERVERS, ONE JOURNEY. The app's shape is a property of the server's
// environment: the shell flag and the billing flag are read from each server
// process on every request. The extension-surface story shows the shell-less
// landing, the app shell, billing off in both shapes, billing on and the
// missing-token error, so the lane runs four dev servers side by side, each on
// its own port and its own Next output directory (Next 16 refuses a second dev
// server per output directory; next.config.ts reads NEXT_DIST_DIR).
//
// Every flag is PINNED in each server's environment rather than omitted: the
// lane's server env merges the runner's, which loads a developer's .env, and
// the readers treat only the exact string 'true' as on, so 'false' and an empty
// token make each server deterministic whatever the runner's .env says.
const GATEWAY_STUB_URL = `http://127.0.0.1:${GATEWAY_STUB_PORT}`;
const DUMMY_STRIPE = {
  STRIPE_SECRET_KEY: 'acceptance-dummy-secret',
  STRIPE_WEBHOOK_SECRET: 'acceptance-dummy-webhook',
  STRIPE_PRICE_ID: 'acceptance-dummy-price',
};
const NO_STRIPE = { STRIPE_SECRET_KEY: '', STRIPE_WEBHOOK_SECRET: '', STRIPE_PRICE_ID: '' };

interface ServerPlan {
  /** Added to the primary port. */
  offset: number;
  shell: 'true' | 'false';
  billing: 'true' | 'false';
  stripe: Record<string, string>;
  gatewayBaseUrl: string;
  gatewayToken: string;
  probe: '1' | '';
}

const SERVERS: ServerPlan[] = [
  // Primary (BASE_URL): shell off, billing off, a stub gateway with a token.
  {
    offset: 0,
    shell: 'false',
    billing: 'false',
    stripe: NO_STRIPE,
    gatewayBaseUrl: GATEWAY_STUB_URL,
    gatewayToken: GATEWAY_STUB_TOKEN,
    probe: '1',
  },
  // Shell on, billing on.
  {
    offset: 1,
    shell: 'true',
    billing: 'true',
    stripe: DUMMY_STRIPE,
    gatewayBaseUrl: '',
    gatewayToken: '',
    probe: '',
  },
  // Shell off, billing on, the stub URL with a blank token (the typed error).
  {
    offset: 2,
    shell: 'false',
    billing: 'true',
    stripe: DUMMY_STRIPE,
    gatewayBaseUrl: GATEWAY_STUB_URL,
    gatewayToken: '',
    probe: '1',
  },
  // Shell on, billing off.
  {
    offset: 3,
    shell: 'true',
    billing: 'false',
    stripe: NO_STRIPE,
    gatewayBaseUrl: '',
    gatewayToken: '',
    probe: '',
  },
];

function webServer(plan: ServerPlan) {
  const port = Number(PORT) + plan.offset;
  const origin = `http://localhost:${port}`;
  return {
    command: `pnpm dev --port ${port}`,
    url: origin,
    reuseExistingServer: !process.env['CI'] && !USING_CUSTOM_ORIGIN,
    timeout: 120_000,
    stdout: 'pipe' as const,
    stderr: 'pipe' as const,
    env: {
      EMAIL_PROVIDER: 'file',
      EMAIL_OUTBOX_PATH: path.resolve('/tmp/starter-acceptance-emails.jsonl'),
      E2E_TEST_OAUTH: '1',
      E2E_TEST_OAUTH_USER_PATH: path.resolve('/tmp/starter-acceptance-oauth-user.json'),
      BETTER_AUTH_URL: origin,
      E2E_DISABLE_RATE_LIMIT: '1',
      NEXT_DIST_DIR: `.next-acceptance-${port}`,
      APP_SHELL_ENABLED: plan.shell,
      BILLING_ENABLED: plan.billing,
      ...plan.stripe,
      LLM_GATEWAY_BASE_URL: plan.gatewayBaseUrl,
      LLM_GATEWAY_TOKEN: plan.gatewayToken,
      E2E_GATEWAY_PROBE: plan.probe,
    },
  };
}

export default defineConfig({
  testDir: 'tests/e2e',
  // Only the acceptance specs. Everything else is the main lane's.
  testMatch: /acceptance.*\.spec\.ts/,
  // Generous next to the main lane's 30s: an acceptance spec is deliberately
  // PACED for a human watching the recording (see the `beat()` / `chapter()`
  // helpers), so it takes longer by design.
  timeout: 120_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  forbidOnly: Boolean(process.env['CI']),
  // NO retries, even in CI. A retry would record a SECOND clip for the same
  // spec, and whoever publishes would then have to choose between them — a
  // receipt of an attempt nobody chose. A flaky acceptance spec is a bug to fix.
  retries: 0,
  workers: 1,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'out/playwright-report-acceptance' }],
  ],
  outputDir: 'out/playwright-output-acceptance',
  use: {
    baseURL: BASE_URL,
    // The whole point of the lane: record every run, pass or fail — at the
    // lane's one fixed frame, so the clip is exactly the viewport.
    video: { mode: 'on', size: ACCEPTANCE_FRAME },
    trace: 'on',
    screenshot: 'only-on-failure',
  },
  // The frame is set AFTER the device spread, so the device's own 1280×720
  // viewport cannot win, and `deviceScaleFactor: 1` keeps one CSS pixel one
  // video pixel. A context a spec opens itself (`browser.newContext()`) inherits
  // both and is never recorded: only the `page` / `context` fixture records.
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: ACCEPTANCE_FRAME, deviceScaleFactor: 1 },
    },
  ],
  webServer: SERVERS.map(webServer),
});
