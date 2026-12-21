import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/lib/db';
import { getBillingState, mapStripeStatus } from '@/lib/billing/status';
import { readBillingConfig, appOrigin } from '@/lib/billing/config';
import { BillingConfigError } from '@/lib/billing/errors';
import { truncateBillingTables } from './helpers/db';

beforeEach(async () => {
  await truncateBillingTables();
});

afterAll(async () => {
  await db.$disconnect();
});

describe('mapStripeStatus', () => {
  it.each([
    ['trialing', 'trialing'],
    ['active', 'active'],
    ['past_due', 'past_due'],
    ['incomplete', 'incomplete'],
    ['canceled', 'canceled'],
    ['unpaid', 'past_due'],
    ['incomplete_expired', 'canceled'],
    ['paused', 'canceled'],
    ['some_future_status', 'canceled'],
  ])('maps %s to %s', (stripe, stored) => {
    expect(mapStripeStatus(stripe)).toBe(stored);
  });
});

describe('getBillingState', () => {
  it('is none when the user has no row', async () => {
    expect(await getBillingState('nobody')).toEqual({ state: 'none', currentPeriodEnd: null });
  });

  it('is none when the row has no status yet', async () => {
    await db.billingSubscription.create({ data: { userId: 'u1', stripeCustomerId: 'cus_1' } });
    expect(await getBillingState('u1')).toEqual({ state: 'none', currentPeriodEnd: null });
  });

  it('returns the mapped status and the period end', async () => {
    const end = new Date('2027-01-15T00:00:00Z');
    await db.billingSubscription.create({
      data: { userId: 'u2', stripeCustomerId: 'cus_2', status: 'unpaid', currentPeriodEnd: end },
    });
    expect(await getBillingState('u2')).toEqual({ state: 'past_due', currentPeriodEnd: end });
  });
});

describe('billing config', () => {
  it('reads the three Stripe variables at call time', () => {
    expect(
      readBillingConfig({
        STRIPE_SECRET_KEY: 'a',
        STRIPE_WEBHOOK_SECRET: 'b',
        STRIPE_PRICE_ID: 'c',
      }),
    ).toEqual({ secretKey: 'a', webhookSecret: 'b', priceId: 'c' });
  });

  it.each(['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'STRIPE_PRICE_ID'])(
    'names %s when it is missing',
    (missing) => {
      const env: Record<string, string | undefined> = {
        STRIPE_SECRET_KEY: 'a',
        STRIPE_WEBHOOK_SECRET: 'b',
        STRIPE_PRICE_ID: 'c',
        [missing]: undefined,
      };
      expect(() => readBillingConfig(env)).toThrow(BillingConfigError);
      expect(() => readBillingConfig(env)).toThrow(missing);
    },
  );

  it('takes the app origin from BETTER_AUTH_URL, else localhost', () => {
    expect(appOrigin({ BETTER_AUTH_URL: 'https://app.example.com' })).toBe(
      'https://app.example.com',
    );
    expect(appOrigin({})).toBe('http://localhost:3000');
  });
});
