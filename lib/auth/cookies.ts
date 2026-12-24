// The attributes of every cookie the app sets, and the names Better-Auth's carry.
// A cookie the app sets itself takes `framedCookieAttributes()`.
//
// Motir shows a built app inside a frame on its own page, so the browser sees the
// app as a third party there. A `SameSite=Lax` cookie is neither stored nor sent
// in that position: sign-in answers 200 and the next page has no session. A
// deployed app therefore uses all three of:
//
//   SameSite=None  the cookie works in a frame on another site;
//   Secure         browsers refuse SameSite=None without it;
//   Partitioned    the cookie is kept apart for each site that frames the app, so
//                  it also works where third-party cookies are blocked, and a
//                  frame on another site never sees the session of the app's tab.
//
// SameSite=Lax was also what kept a request from another site from carrying the
// session. lib/auth/cross-origin.ts does that job now; do not remove one without
// the other.

/** Local development runs on plain http, where a Secure cookie may be refused. */
function isDeployedOverHttps(): boolean {
  return (
    process.env['NODE_ENV'] === 'production' ||
    (process.env['BETTER_AUTH_URL'] ?? '').startsWith('https://')
  );
}

export interface FramedCookieAttributes {
  sameSite: 'none' | 'lax';
  secure: boolean;
  partitioned?: true;
}

/** What any cookie needs to be kept while the app is shown in Motir's frame. */
export function framedCookieAttributes(): FramedCookieAttributes {
  return isDeployedOverHttps()
    ? { sameSite: 'none', secure: true, partitioned: true }
    : { sameSite: 'lax', secure: false };
}

export interface AuthCookieAttributes extends FramedCookieAttributes {
  httpOnly: true;
}

export function authCookieAttributes(): AuthCookieAttributes {
  return { httpOnly: true, ...framedCookieAttributes() };
}

/**
 * The first part of each cookie's name. Partitioned cookies need a name of their
 * own: a browser keeps one BESIDE an unpartitioned cookie of the same name and
 * sends both, oldest first, and Better-Auth reads the first. Under the old name, a
 * session cookie set before this change would hide every later sign-in until it
 * expired.
 */
export function authCookiePrefix(): string {
  return isDeployedOverHttps() ? 'app-auth' : 'better-auth';
}
