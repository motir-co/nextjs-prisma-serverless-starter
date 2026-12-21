import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { config as loadEnv } from 'dotenv';

// Load .env into process.env before Vitest evaluates the test files. Next.js
// does this automatically at runtime; Vitest does not. Without this load,
// lib/db.ts throws "DATABASE_URL is not set" at module-import time and the
// suite fails before any test runs.
loadEnv();

// Test-only defaults for the env vars `lib/auth/index.ts` reads at module
// load. We do NOT overwrite anything a developer set in .env (override:false
// is dotenv's default). These placeholders only kick in when a CI/dev shell
// has nothing set — they let the auth module import without throwing, which
// is required for any test that touches Better-Auth's surface. They never
// reach a real OAuth server.
process.env['GOOGLE_CLIENT_ID'] ??= 'test-google-client-id';
process.env['GOOGLE_CLIENT_SECRET'] ??= 'test-google-client-secret';
process.env['BETTER_AUTH_SECRET'] ??= 'test-better-auth-secret-32-bytes-long-please';

// The globs the runner collects. Exported so tests/test-lane-guard.test.ts
// reads the same value the runner uses and can fail on a test file this
// config would silently skip.
export const TEST_INCLUDE = ['tests/**/*.test.{ts,tsx}'];

// Vitest runs Node integration tests against a real Postgres by default.
// A `.tsx` component test opts into jsdom for that one file with a
// `// @vitest-environment jsdom` docblock on its first line; every other
// test stays in the node environment.
export default defineConfig({
  test: {
    environment: 'node',
    include: TEST_INCLUDE,
    // DB-backed tests share connections to the local Postgres; running
    // them in parallel forks would cause cross-test row interference.
    // Serial is fine — total suite is small.
    fileParallelism: false,
    sequence: {
      concurrent: false,
    },
    testTimeout: 15_000,
    // Coverage over exactly the story's new source files, each held to 80%.
    // `pnpm test:coverage` runs the whole suite with this block.
    coverage: {
      provider: 'v8',
      include: [
        'lib/llm/**',
        'lib/billing/**',
        'lib/app-shell/**',
        'components/AppShell*.tsx',
        'components/SignOutButton.tsx',
        'components/BillingPanel.tsx',
        'app/api/billing/**',
        'app/(authed)/billing/**',
        'app/(authed)/layout.tsx',
      ],
      thresholds: { perFile: true, lines: 80, branches: 80, functions: 80 },
    },
  },
  resolve: {
    alias: {
      '@': resolve(fileURLToPath(new URL('.', import.meta.url))),
    },
  },
});
