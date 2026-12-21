import { db } from '@/lib/db';

// Truncate every table the auth surface owns, restarting identity counters
// and cascading FK rows. Cheaper than `migrate reset` and idempotent — each
// test's beforeEach calls this so test ordering doesn't matter.
//
// Add tables here as your project grows.
export async function truncateAuthTables(): Promise<void> {
  await db.$executeRawUnsafe(
    'TRUNCATE TABLE "session", "account", "verification", "user" RESTART IDENTITY CASCADE',
  );
}

// Truncate the billing table. Rows carry a plain userId (no FK to user), so
// this is independent of truncateAuthTables.
export async function truncateBillingTables(): Promise<void> {
  await db.$executeRawUnsafe('TRUNCATE TABLE "BillingSubscription" RESTART IDENTITY');
}
