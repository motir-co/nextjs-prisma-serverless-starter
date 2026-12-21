import { readGatewayConfig, type GatewayEnv } from './config';
import { LlmGatewayRequestError } from './errors';

/** The gateway's OpenAI-compatible chat route (motir-gateway router/relay.go). */
export const CHAT_COMPLETIONS_PATH = '/v1/chat/completions';
const DEFAULT_TIMEOUT_MS = 60_000;

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface CompleteRequest {
  model: string;
  messages: LlmMessage[];
  maxTokens?: number;
  temperature?: number;
}

export interface LlmUsage {
  promptTokens?: number;
  completionTokens?: number;
}

export interface CompleteResult {
  text: string;
  usage: LlmUsage;
}

export interface LlmClientOptions {
  /** Defaults to the process environment, read when `complete` is called. */
  env?: GatewayEnv;
  /** Injectable for tests; defaults to the global fetch. */
  fetch?: typeof fetch;
  timeoutMs?: number;
}

interface ChatCompletionBody {
  choices?: { message?: { content?: string | null } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

function describeFailure(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function send(doFetch: typeof fetch, url: string, init: RequestInit): Promise<Response> {
  try {
    return await doFetch(url, init);
  } catch (error) {
    throw new LlmGatewayRequestError(0, describeFailure(error));
  }
}

async function parseReply(response: Response): Promise<CompleteResult> {
  const raw = await response.text();
  if (!response.ok) throw new LlmGatewayRequestError(response.status, raw);
  let body: ChatCompletionBody;
  try {
    body = JSON.parse(raw) as ChatCompletionBody;
  } catch {
    throw new LlmGatewayRequestError(response.status, `Unreadable gateway reply: ${raw}`);
  }
  return {
    text: body.choices?.[0]?.message?.content ?? '',
    usage: {
      promptTokens: body.usage?.prompt_tokens,
      completionTokens: body.usage?.completion_tokens,
    },
  };
}

export function createLlmClient(options: LlmClientOptions = {}) {
  return {
    async complete(request: CompleteRequest): Promise<CompleteResult> {
      const { baseUrl, token } = readGatewayConfig(options.env);
      const response = await send(options.fetch ?? fetch, `${baseUrl}${CHAT_COMPLETIONS_PATH}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          model: request.model,
          messages: request.messages,
          max_tokens: request.maxTokens,
          temperature: request.temperature,
        }),
        signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
      });
      return parseReply(response);
    },
  };
}

/** The default client, reading the process environment on each call. */
export const llm = createLlmClient();
