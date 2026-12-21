import { BillingConfigError } from './errors';

export type BillingEnv = Record<string, string | undefined>;

export interface BillingConfig {
  secretKey: string;
  webhookSecret: string;
  priceId: string;
}

function required(env: BillingEnv, variable: string): string {
  const value = env[variable];
  if (!value) throw new BillingConfigError(variable);
  return value;
}

/**
 * Reads the Stripe variables at CALL time, never at module load, so an app
 * with billing off (and no Stripe variable set) imports this file safely.
 */
export function readBillingConfig(env: BillingEnv = process.env): BillingConfig {
  return {
    secretKey: required(env, 'STRIPE_SECRET_KEY'),
    webhookSecret: required(env, 'STRIPE_WEBHOOK_SECRET'),
    priceId: required(env, 'STRIPE_PRICE_ID'),
  };
}

/**
 * The app's public origin for Checkout's absolute return URLs. Reuses the
 * variable Better-Auth already reads; never `request.url`'s origin, which is
 * wrong behind a proxy.
 */
export function appOrigin(env: BillingEnv = process.env): string {
  return env['BETTER_AUTH_URL'] ?? 'http://localhost:3000';
}
