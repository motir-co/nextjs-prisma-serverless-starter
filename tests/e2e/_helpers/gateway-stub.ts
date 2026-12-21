import { createServer, type Server } from 'node:http';
import { CHAT_COMPLETIONS_PATH } from '../../../lib/llm/client';

/** A fixed port the lane config and the spec share; override with GATEWAY_STUB_PORT. */
export const GATEWAY_STUB_PORT = Number(process.env['GATEWAY_STUB_PORT'] ?? 3290);
export const GATEWAY_STUB_TOKEN = 'acceptance-stub-token';
export const GATEWAY_STUB_REPLY = 'Hello from the stub gateway.';

export interface StubRequest {
  method: string | undefined;
  path: string | undefined;
  authorization: string | undefined;
}

export interface GatewayStub {
  requests: StubRequest[];
  close: () => Promise<void>;
}

/** A local stand-in for the Motir gateway: OpenAI-style chat completions, recorded. */
export async function startGatewayStub(): Promise<GatewayStub> {
  const requests: StubRequest[] = [];
  const server: Server = createServer((req, res) => {
    requests.push({
      method: req.method,
      path: req.url,
      authorization: req.headers.authorization,
    });
    req.resume();
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url !== CHAT_COMPLETIONS_PATH) {
        res.statusCode = 404;
        res.end('{}');
        return;
      }
      res.end(
        JSON.stringify({
          choices: [{ message: { content: GATEWAY_STUB_REPLY } }],
          usage: { prompt_tokens: 3, completion_tokens: 5 },
        }),
      );
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(GATEWAY_STUB_PORT, '127.0.0.1', resolve);
  });
  return {
    requests,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
