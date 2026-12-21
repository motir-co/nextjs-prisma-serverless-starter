import type { ReactNode } from 'react';
import { SignOutButton } from '@/components/SignOutButton';

/**
 * The signed-in frame of an app with one destination: no sidebar, no
 * navigation, no brand, no top bar, no menu toggle at any width and no
 * reserved column. The page is the whole viewport; the sign-out control is the
 * last content of the page.
 */
export function AppShellLessFrame({ children }: { children: ReactNode }) {
  return (
    <main
      id="main"
      className="flex min-h-screen w-full flex-col gap-4 bg-(--el-page-bg) p-(--spacing-card-padding) text-(--el-page-text)"
    >
      {children}
      <div>
        <SignOutButton />
      </div>
    </main>
  );
}
