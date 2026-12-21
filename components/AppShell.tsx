import type { ReactNode } from 'react';
import { AppShellNav } from '@/components/AppShellNav';

/**
 * The signed-in frame of an app with more than one destination: a left sidebar
 * (brand, navigation, the signed-in email and sign-out) beside a main landmark
 * holding the page. The page itself is the shell: no bordered wrapper.
 * Composed only from the design-system exports and the --el-* / shape tokens.
 */
export function AppShell({
  email,
  billingEnabled,
  children,
}: {
  email: string;
  billingEnabled: boolean;
  children: ReactNode;
}) {
  return (
    <AppShellNav email={email} billingEnabled={billingEnabled}>
      {children}
    </AppShellNav>
  );
}
