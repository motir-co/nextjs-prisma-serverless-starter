import { NextResponse, type NextRequest } from 'next/server';
import { getSessionCookie } from 'better-auth/cookies';
import { authCookiePrefix } from '@/lib/auth/cookies';
import { isForeignStateChange } from '@/lib/auth/cross-origin';
import { frameAncestorsPolicy } from '@/lib/auth/frame-ancestors';

// Runs before every page and route, and does three things in order:
//
//   1. refuses a state-changing request from another site (lib/auth/cross-origin.ts);
//   2. sends a visitor with no session cookie from a protected page to /sign-in;
//   3. tells the browser who may frame the app (lib/auth/frame-ancestors.ts).
//
// The second is an optimistic cookie-presence check, the pattern Better-Auth
// recommends — full session validation (a DB call) is too expensive to run on
// every request. Each protected page/route still re-checks the session
// server-side via `getSession()` for actual enforcement.
//
// Next.js 16 renamed the `middleware.ts` file convention to `proxy.ts`
// (https://nextjs.org/docs/messages/middleware-to-proxy). The exported
// function is now `proxy`, and Proxy defaults to the Node.js runtime
// rather than Edge — Better-Auth's `getSessionCookie` works in both.

// The URL paths of the pages under app/(authed)/*. `(authed)` is a Next.js route
// group: it groups files but adds no URL segment, so the paths are listed here. As
// new authed pages are added, append them to this list.
const protectedPaths = ['/dashboard'];

function isProtected(pathname: string): boolean {
  return protectedPaths.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

function answer(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl;
  if (isProtected(pathname) && !getSessionCookie(request, { cookiePrefix: authCookiePrefix() })) {
    const signInUrl = new URL('/sign-in', request.url);
    signInUrl.searchParams.set('next', pathname);
    return NextResponse.redirect(signInUrl);
  }
  return NextResponse.next();
}

export function proxy(request: NextRequest) {
  if (isForeignStateChange(request)) {
    return NextResponse.json({ error: 'Cross-site request refused' }, { status: 403 });
  }
  const response = answer(request);
  response.headers.set('Content-Security-Policy', frameAncestorsPolicy());
  return response;
}

export const config = {
  // Everything except the build's own static files. Do not narrow this to the
  // protected pages: the first and third checks must hold on every route.
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
