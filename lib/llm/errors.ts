// Typed errors for the gateway LLM client. Kept in their own file so callers
// can branch on them without importing the client.

export type GatewayVariable = 'LLM_GATEWAY_BASE_URL' | 'LLM_GATEWAY_TOKEN';

const MAX_BODY_LENGTH = 500;

/** A required gateway environment variable is missing or blank. */
export class LlmGatewayConfigError extends Error {
  readonly code = 'LLM_GATEWAY_NOT_CONFIGURED' as const;
  readonly variable: GatewayVariable;
  constructor(variable: GatewayVariable) {
    super(`${variable} is not set. Set it to call the Motir gateway (see .env.example).`);
    this.name = 'LlmGatewayConfigError';
    this.variable = variable;
  }
}

/**
 * The gateway answered non-2xx (`status` is the HTTP status, so a caller can
 * branch on 402/429 for no credit or an exhausted budget), or the request
 * itself failed (`status` 0: network error or timeout).
 */
export class LlmGatewayRequestError extends Error {
  readonly code = 'LLM_GATEWAY_REQUEST_FAILED' as const;
  readonly status: number;
  readonly body: string;
  constructor(status: number, body: string) {
    const text = body.slice(0, MAX_BODY_LENGTH);
    super(
      status === 0
        ? `The gateway request failed: ${text}`
        : `The gateway answered ${status}: ${text}`,
    );
    this.name = 'LlmGatewayRequestError';
    this.status = status;
    this.body = text;
  }
}
