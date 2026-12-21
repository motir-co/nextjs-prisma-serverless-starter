import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { LlmGatewayConfigError, LlmGatewayRequestError, createLlmClient, llm } from '@/lib/llm';
import { CHAT_COMPLETIONS_PATH } from '@/lib/llm/client';
import { readGatewayConfig } from '@/lib/llm/config';

const ENV = { LLM_GATEWAY_BASE_URL: 'https://gw.example/', LLM_GATEWAY_TOKEN: 'tok_123' };
const REQUEST = { model: 'm', messages: [{ role: 'user' as const, content: 'hi' }] };

function reply(status: number, body: unknown): Response {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
}

describe('gateway LLM client', () => {
  it('POSTs to the gateway with the bearer token and returns the reply text and usage', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      reply(200, {
        choices: [{ message: { content: 'hello' } }],
        usage: { prompt_tokens: 3, completion_tokens: 5 },
      }),
    );
    const client = createLlmClient({ env: ENV, fetch: fetchMock as unknown as typeof fetch });

    const result = await client.complete({ ...REQUEST, maxTokens: 10, temperature: 0.2 });

    expect(result).toEqual({ text: 'hello', usage: { promptTokens: 3, completionTokens: 5 } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`https://gw.example${CHAT_COMPLETIONS_PATH}`);
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['Authorization']).toBe('Bearer tok_123');
    expect(JSON.parse(init.body as string)).toMatchObject({ model: 'm', max_tokens: 10 });
  });

  it('returns empty text and empty usage when the reply carries neither', async () => {
    const fetchMock = vi.fn().mockResolvedValue(reply(200, {}));
    const client = createLlmClient({ env: ENV, fetch: fetchMock as unknown as typeof fetch });
    expect(await client.complete(REQUEST)).toEqual({
      text: '',
      usage: { promptTokens: undefined, completionTokens: undefined },
    });
  });

  it.each([
    ['LLM_GATEWAY_BASE_URL', { LLM_GATEWAY_TOKEN: 'tok' }],
    ['LLM_GATEWAY_BASE_URL', { LLM_GATEWAY_BASE_URL: '  ', LLM_GATEWAY_TOKEN: 'tok' }],
    ['LLM_GATEWAY_TOKEN', { LLM_GATEWAY_BASE_URL: 'https://gw.example' }],
    ['LLM_GATEWAY_TOKEN', { LLM_GATEWAY_BASE_URL: 'https://gw.example', LLM_GATEWAY_TOKEN: '' }],
  ])('names %s when it is missing and makes no network call', async (variable, env) => {
    const fetchMock = vi.fn();
    const client = createLlmClient({ env, fetch: fetchMock as unknown as typeof fetch });

    const failure = await client.complete(REQUEST).catch((e: unknown) => e);

    expect(failure).toBeInstanceOf(LlmGatewayConfigError);
    expect((failure as LlmGatewayConfigError).variable).toBe(variable);
    expect((failure as Error).message).toContain(variable);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('checks the base URL before the token', () => {
    expect(() => readGatewayConfig({})).toThrow(/LLM_GATEWAY_BASE_URL/);
  });

  it.each([402, 429, 500])('rejects a %i reply with the status and body', async (status) => {
    const fetchMock = vi.fn().mockResolvedValue(reply(status, 'out of credit'));
    const client = createLlmClient({ env: ENV, fetch: fetchMock as unknown as typeof fetch });

    const failure = await client.complete(REQUEST).catch((e: unknown) => e);

    expect(failure).toBeInstanceOf(LlmGatewayRequestError);
    expect((failure as LlmGatewayRequestError).status).toBe(status);
    expect((failure as LlmGatewayRequestError).body).toBe('out of credit');
  });

  it('wraps a thrown fetch as a status 0 request error', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('socket hang up'));
    const client = createLlmClient({ env: ENV, fetch: fetchMock as unknown as typeof fetch });

    const failure = await client.complete(REQUEST).catch((e: unknown) => e);

    expect(failure).toBeInstanceOf(LlmGatewayRequestError);
    expect((failure as LlmGatewayRequestError).status).toBe(0);
    expect((failure as Error).message).toContain('socket hang up');
  });

  it('wraps a non-Error rejection and an unreadable 200 body', async () => {
    const rejecting = createLlmClient({
      env: ENV,
      fetch: vi.fn().mockRejectedValue('boom') as unknown as typeof fetch,
    });
    await expect(rejecting.complete(REQUEST)).rejects.toMatchObject({ status: 0 });

    const garbled = createLlmClient({
      env: ENV,
      fetch: vi.fn().mockResolvedValue(reply(200, 'not json')) as unknown as typeof fetch,
    });
    await expect(garbled.complete(REQUEST)).rejects.toBeInstanceOf(LlmGatewayRequestError);
  });

  it('truncates a long gateway error body', () => {
    expect(new LlmGatewayRequestError(500, 'x'.repeat(900)).body).toHaveLength(500);
  });

  it('is safe to import with no gateway variables and only fails when called', async () => {
    const saved = { ...process.env };
    delete process.env['LLM_GATEWAY_BASE_URL'];
    delete process.env['LLM_GATEWAY_TOKEN'];
    try {
      await expect(llm.complete(REQUEST)).rejects.toBeInstanceOf(LlmGatewayConfigError);
    } finally {
      process.env = saved;
    }
  });
});
