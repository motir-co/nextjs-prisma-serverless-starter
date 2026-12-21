import 'server-only';
import Stripe from 'stripe';
import { readBillingConfig } from './config';

let client: Stripe | undefined;

/** Builds the Stripe client on first use; nothing is constructed at module load. */
export function getStripe(): Stripe {
  client ??= new Stripe(readBillingConfig().secretKey);
  return client;
}
