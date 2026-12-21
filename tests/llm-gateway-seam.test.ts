import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join, relative, sep } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { LlmGatewayConfigError, LlmGatewayRequestError, createLlmClient } from '@/lib/llm';
import { CHAT_COMPLETIONS_PATH } from '@/lib/llm/client';

const ROOT = process.cwd();
const TOKEN = 'tok_seam_123';
const REQUEST = { model: 'm-1', messages: [{ role: 'user' as const, content: 'hi' }] };

interface Recorded {
  method: string | undefined;
  url: string | undefined;
  authorization: string | undefined;
  body: string;
}

type Handler = (req: IncomingMessage, res: ServerResponse) => void;

let server: Server;
let baseUrl: string;
let requests: Recorded[] = [];
let handler: Handler = (_req, res) => res.end('{}');

beforeAll(async () => {
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      requests.push({
        method: req.method,
        url: req.url,
        authorization: req.headers.authorization,
        body: Buffer.concat(chunks).toString('utf8'),
      });
      handler(req, res);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

afterEach(() => {
  requests = [];
  handler = (_req, res) => res.end('{}');
});

const clientFor = (env: Record<string, string | undefined>) => createLlmClient({ env });
const env = () => ({ LLM_GATEWAY_BASE_URL: baseUrl, LLM_GATEWAY_TOKEN: TOKEN });

describe('the client over a real socket', () => {
  it('POSTs to the base URL plus the chat path with a bearer token and reads the reply', async () => {
    handler = (_req, res) => {
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          choices: [{ message: { content: 'hello' } }],
          usage: { prompt_tokens: 4, completion_tokens: 6 },
        }),
      );
    };
    const result = await clientFor(env()).complete(REQUEST);
    expect(result).toEqual({ text: 'hello', usage: { promptTokens: 4, completionTokens: 6 } });
    expect(requests).toHaveLength(1);
    const [seen] = requests;
    expect(seen?.method).toBe('POST');
    expect(seen?.url).toBe(CHAT_COMPLETIONS_PATH);
    expect(seen?.authorization).toBe(`Bearer ${TOKEN}`);
    expect(JSON.parse(seen?.body ?? '')).toMatchObject({
      model: 'm-1',
      messages: REQUEST.messages,
    });
  });

  it.each([
    [402, 'no credit'],
    [429, 'budget exhausted'],
    [500, 'upstream broke'],
  ])(
    'turns a %i into LlmGatewayRequestError with that status and body, without retrying',
    async (status, text) => {
      handler = (_req, res) => {
        res.statusCode = status;
        res.end(text);
      };
      const error = await clientFor(env())
        .complete(REQUEST)
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(LlmGatewayRequestError);
      expect((error as LlmGatewayRequestError).status).toBe(status);
      expect((error as LlmGatewayRequestError).body).toBe(text);
      expect(requests).toHaveLength(1);
    },
  );

  it('reports status 0 when the socket is destroyed mid-request', async () => {
    handler = (req) => req.socket.destroy();
    const error = await clientFor(env())
      .complete(REQUEST)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LlmGatewayRequestError);
    expect((error as LlmGatewayRequestError).status).toBe(0);
  });

  it('reports status 0 when the port refuses the connection', async () => {
    const closed = createServer();
    await new Promise<void>((resolve) => closed.listen(0, '127.0.0.1', resolve));
    const port = (closed.address() as AddressInfo).port;
    await new Promise<void>((resolve) => closed.close(() => resolve()));
    const error = await clientFor({
      LLM_GATEWAY_BASE_URL: `http://127.0.0.1:${port}`,
      LLM_GATEWAY_TOKEN: TOKEN,
    })
      .complete(REQUEST)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LlmGatewayRequestError);
    expect((error as LlmGatewayRequestError).status).toBe(0);
  });

  it('names LLM_GATEWAY_TOKEN when only the token is missing, with no request sent', async () => {
    const error = await clientFor({ LLM_GATEWAY_BASE_URL: baseUrl })
      .complete(REQUEST)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LlmGatewayConfigError);
    expect((error as LlmGatewayConfigError).variable).toBe('LLM_GATEWAY_TOKEN');
    expect(requests).toHaveLength(0);
  });

  it('names LLM_GATEWAY_BASE_URL when the base URL is missing, with no request sent', async () => {
    const error = await clientFor({ LLM_GATEWAY_TOKEN: TOKEN })
      .complete(REQUEST)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LlmGatewayConfigError);
    expect((error as LlmGatewayConfigError).variable).toBe('LLM_GATEWAY_BASE_URL');
    expect(requests).toHaveLength(0);
  });
});

const HAS_GIT = existsSync(join(ROOT, '.git'));

describe('provider keys', () => {
  it.skipIf(!HAS_GIT)('appear in no tracked file', () => {
    let output = '';
    try {
      output = execFileSync(
        'git',
        ['grep', '-nE', '(OPENAI|ANTHROPIC|GEMINI|MISTRAL)[A-Z_]*_API_KEY'],
        { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
      );
    } catch (error) {
      // git grep exits 1 when nothing matches, which is the passing case.
      if ((error as { status?: number }).status !== 1) throw error;
    }
    expect(
      output.split('\n').filter((l) => !l.startsWith('tests/llm-gateway-seam.test.ts')),
    ).toEqual(['']);
  });

  it.skipIf(HAS_GIT)(
    'are not searched in a checkout with no .git (skipped: no git history)',
    () => {
      expect(HAS_GIT).toBe(false);
    },
  );
});

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

describe('the server-only boundary', () => {
  it('opens lib/llm/index.ts with the server-only import', () => {
    const head = readFileSync(join(ROOT, 'lib/llm/index.ts'), 'utf8')
      .split('\n')
      .slice(0, 3)
      .join('\n');
    expect(head).toMatch(/import 'server-only';/);
  });

  it('is imported by no components file and no use-client file', () => {
    const LLM_IMPORT = /from\s+['"](?:@\/lib\/llm|(?:\.{1,2}\/)+lib\/llm)/;
    const offenders = ['app', 'components', 'features']
      .filter((d) => existsSync(join(ROOT, d)))
      .flatMap((d) => walk(join(ROOT, d)))
      .filter((f) => /\.(ts|tsx)$/.test(f))
      .map((f) => ({
        path: relative(ROOT, f).split(sep).join('/'),
        content: readFileSync(f, 'utf8'),
      }))
      .filter(
        ({ path, content }) =>
          LLM_IMPORT.test(content) &&
          (path.startsWith('components/') || /^\s*['"]use client['"]/m.test(content)),
      )
      .map(({ path }) => path);
    expect(offenders).toEqual([]);
  });
});
