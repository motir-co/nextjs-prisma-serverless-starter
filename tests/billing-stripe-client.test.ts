import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('getStripe', () => {
  it('builds nothing at import time, so billing off needs no Stripe variable', async () => {
    vi.stubEnv('STRIPE_SECRET_KEY', '');
    await expect(import('@/lib/billing/stripe')).resolves.toBeDefined();
  });

  it('throws a typed config error when the key is missing', async () => {
    vi.stubEnv('STRIPE_SECRET_KEY', '');
    const { getStripe } = await import('@/lib/billing/stripe');
    expect(() => getStripe()).toThrow('STRIPE_SECRET_KEY');
  });

  it('builds one client and reuses it', async () => {
    vi.stubEnv('STRIPE_SECRET_KEY', 'placeholder');
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', 'w');
    vi.stubEnv('STRIPE_PRICE_ID', 'p');
    const { getStripe } = await import('@/lib/billing/stripe');
    expect(getStripe()).toBe(getStripe());
  });
});
