// The signed-in frame, and the one gate for the whole (authed) group: it reads
// the session itself rather than relying on proxy.ts, whose matcher lists URL
// paths (/dashboard/:path*) and so does not cover every route under this group.
//
// The frame depends on the app, not on the page: an app with more than one
// destination sets APP_SHELL_ENABLED=true and gets the app shell; an app with
// one destination gets the shell-less frame (see lib/app-shell/flags.ts).

import { redirect } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { AppShellLessFrame } from '@/components/AppShellLessFrame';
import { getSession } from '@/lib/auth';
import { isAppShellEnabled, isBillingEnabled } from '@/lib/app-shell/flags';

export default async function AuthedLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (!session) redirect('/sign-in');

  if (isAppShellEnabled()) {
    return (
      <AppShell email={session.user.email} billingEnabled={isBillingEnabled()}>
        {children}
      </AppShell>
    );
  }
  return <AppShellLessFrame>{children}</AppShellLessFrame>;
}
