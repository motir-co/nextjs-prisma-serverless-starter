// Refuses a state-changing request that a page of another site sent (CSRF).
//
// The session cookie is SameSite=None (lib/auth/cookies.ts), so a form on any
// site can post to this app with the person's session attached. proxy.ts asks
// this question before every route runs, so a new route is covered without having
// to remember it. Better-Auth's own origin check covers /api/auth/* only.
//
// The browser says where a request came from, and a page cannot forge it:
//
//   Sec-Fetch-Site  sent by every current browser over https. `same-origin` is
//                   the app itself and `none` is the person (the address bar).
//   Origin          the fallback, compared with the host the request reached.
//
// A request with neither did not come from a page in a browser: a webhook or
// another server, which holds no session cookie. It is not CSRF and passes.
//
// GET, HEAD and OPTIONS pass, so a GET handler must never change state. A sign-in
// provider that answers with a cross-site POST (Apple's `form_post`) would need an
// exception here for its callback path; Google answers with a GET.

const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);

function parseUrl(value: string | null | undefined): URL | null {
  return value && URL.canParse(value) ? new URL(value) : null;
}

/** The hosts this app answers on: the request's own, and its public address. */
function ownHosts(headers: Headers): Array<string | null | undefined> {
  return [
    headers.get('host'),
    headers.get('x-forwarded-host'),
    parseUrl(process.env['BETTER_AUTH_URL'])?.host,
  ];
}

export function isForeignStateChange(request: { method: string; headers: Headers }): boolean {
  if (safeMethods.has(request.method)) return false;

  const { headers } = request;
  const origin = headers.get('origin');
  const site = headers.get('sec-fetch-site');

  if (site === 'same-origin' || site === 'none') return false;
  // The app's public address may call the app at another of its hosts.
  if (site) return origin === null || origin !== parseUrl(process.env['BETTER_AUTH_URL'])?.origin;
  if (origin === null) return false;
  // `Origin: null` (a sandboxed page) does not parse, and is refused.
  const originHost = parseUrl(origin)?.host;
  return !originHost || !ownHosts(headers).includes(originHost);
}
