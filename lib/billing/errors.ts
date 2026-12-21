// Typed errors for the billing module. Callers branch on the class, never on
// message text.

export class BillingConfigError extends Error {
  readonly variable: string;
  constructor(variable: string) {
    super(`Billing is enabled but ${variable} is not set.`);
    this.name = 'BillingConfigError';
    this.variable = variable;
  }
}

export class BillingWebhookSignatureError extends Error {
  constructor(reason: string) {
    super(`Stripe webhook signature rejected: ${reason}`);
    this.name = 'BillingWebhookSignatureError';
  }
}
