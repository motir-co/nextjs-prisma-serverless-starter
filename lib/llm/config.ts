import { LlmGatewayConfigError, type GatewayVariable } from './errors';

/** The slice of an environment the client reads (`process.env` fits). */
export type GatewayEnv = Record<string, string | undefined>;

export interface GatewayConfig {
  baseUrl: string;
  token: string;
}

function readVariable(env: GatewayEnv, name: GatewayVariable): string {
  const value = env[name]?.trim();
  if (!value) throw new LlmGatewayConfigError(name);
  return value;
}

/**
 * Reads the two gateway variables at CALL time, not module load, so a project
 * with no gateway configured still builds and boots. The base URL is checked
 * first; a trailing slash is trimmed.
 */
export function readGatewayConfig(env: GatewayEnv = process.env): GatewayConfig {
  const baseUrl = readVariable(env, 'LLM_GATEWAY_BASE_URL').replace(/\/+$/, '');
  const token = readVariable(env, 'LLM_GATEWAY_TOKEN');
  return { baseUrl, token };
}
