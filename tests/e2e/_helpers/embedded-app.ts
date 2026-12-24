import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { config as loadEnv } from 'dotenv';

// The starter as Motir shows it: served over HTTPS, inside a frame on a page of
// another site.
//
// Cookie rules depend on the scheme and on which SITE each page is on, so plain
// http://localhost cannot stand in for it. One TLS front terminates HTTPS for
// three names. A browser resolves every `*.localhost` name to this machine and
// treats each as its own site, exactly as `app.motir.co` and an app on
// `motir.site` are:
//
//   starter.localhost  the app (a second dev server, playwright.config.ts)
//   motir.localhost    a page that frames the app, as Motir's app page does
//   evil.localhost     a page of a site nobody trusts

// playwright.config.ts imports this file before it loads .env itself.
loadEnv();

const BASE_URL = process.env['E2E_BASE_URL'] ?? `http://localhost:${process.env['PORT'] ?? '3000'}`;
const BASE_PORT = Number(new URL(BASE_URL).port || '3000');

/** The second dev server's plain-HTTP port, which only the front talks to. */
export const EMBEDDED_APP_PORT = BASE_PORT + 1;
export const APP_SERVER_URL = `http://localhost:${EMBEDDED_APP_PORT}`;
const FRONT_PORT = BASE_PORT + 443;

export const APP_ORIGIN = `https://starter.localhost:${FRONT_PORT}`;
export const MOTIR_ORIGIN = `https://motir.localhost:${FRONT_PORT}`;
export const EVIL_ORIGIN = `https://evil.localhost:${FRONT_PORT}`;

/** The sandbox Motir's app page puts on the frame (motir-core, `AppFrame.tsx`). */
const MOTIR_SANDBOX =
  'allow-scripts allow-same-origin allow-forms allow-modals allow-downloads allow-popups allow-popups-to-escape-sandbox';

/** What the app received: enough to prove a cookie rode along on a request. */
export interface SeenRequest {
  method: string;
  path: string;
  cookie: string;
}

export interface EmbeddedFront {
  seen: SeenRequest[];
  close: () => Promise<void>;
}

function selfSignedCertificate(): { key: Buffer; cert: Buffer } {
  const dir = mkdtempSync(join(tmpdir(), 'starter-e2e-tls-'));
  try {
    const [key, cert] = [join(dir, 'key.pem'), join(dir, 'cert.pem')];
    execFileSync(
      'openssl',
      ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost']
        .concat(['-addext', 'subjectAltName=DNS:localhost,DNS:*.localhost'])
        .concat(['-keyout', key, '-out', cert]),
      { stdio: 'ignore' },
    );
    return { key: readFileSync(key), cert: readFileSync(cert) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The two pages that are not the app: one frames it, one attacks it. */
function pageFor(hostname: string, url: URL): string {
  const target = url.searchParams.get('target') ?? '/';
  if (hostname === 'motir.localhost' || url.pathname === '/frame') {
    return `<!doctype html><title>${hostname}</title><iframe name="app" src="${APP_ORIGIN}${target}" sandbox="${MOTIR_SANDBOX}" width="900" height="700"></iframe>`;
  }
  return `<!doctype html><title>${hostname}</title><form method="post" action="${APP_ORIGIN}${target}"><button>Win a prize</button></form>`;
}

function forwardedHeaders(req: http.IncomingMessage): http.OutgoingHttpHeaders {
  return { ...req.headers, 'x-forwarded-proto': 'https', 'x-forwarded-host': req.headers.host };
}

function forward(req: http.IncomingMessage, res: http.ServerResponse): void {
  const upstream = http.request(
    {
      host: 'localhost',
      port: EMBEDDED_APP_PORT,
      method: req.method,
      path: req.url,
      headers: forwardedHeaders(req),
    },
    (answer) => {
      res.writeHead(answer.statusCode ?? 502, answer.rawHeaders);
      answer.pipe(res);
    },
  );
  upstream.on('error', () => res.writableEnded || res.writeHead(502).end());
  req.pipe(upstream);
}

/** The dev server's hot-reload socket, passed through untouched. */
function forwardUpgrade(req: http.IncomingMessage, socket: net.Socket, head: Buffer): void {
  const upstream = net.connect(EMBEDDED_APP_PORT, 'localhost', () => {
    const headers = Object.entries(req.headers).map(([name, value]) => `${name}: ${String(value)}`);
    upstream.write(`GET ${req.url} HTTP/1.1\r\n${headers.join('\r\n')}\r\n\r\n`);
    upstream.write(head);
    upstream.pipe(socket).pipe(upstream);
  });
  upstream.on('error', () => socket.destroy());
  socket.on('error', () => upstream.destroy());
}

/** Starts the TLS front. Close it in `afterAll`. */
export async function startEmbeddedFront(): Promise<EmbeddedFront> {
  const seen: SeenRequest[] = [];
  const server = https.createServer(selfSignedCertificate(), (req, res) => {
    const url = new URL(req.url ?? '/', `https://${req.headers.host}`);
    if (url.hostname !== 'starter.localhost') {
      res.writeHead(200, { 'content-type': 'text/html' }).end(pageFor(url.hostname, url));
      return;
    }
    seen.push({
      method: req.method ?? '',
      path: url.pathname,
      cookie: req.headers.cookie ?? '',
    });
    forward(req, res);
  });
  server.on('upgrade', forwardUpgrade);
  await new Promise<void>((resolve) => server.listen(FRONT_PORT, resolve));
  return {
    seen,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
