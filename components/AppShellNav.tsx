'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { CreditCard, Home, Menu } from 'lucide-react';
import { Button } from '@/components/ui';
import { SignOutButton } from '@/components/SignOutButton';

const LINK_BASE =
  'flex h-(--height-control-32) items-center gap-2 rounded-(--radius-control) px-(--spacing-control-x-12) text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--focus-ring-color)';
const LINK_ACTIVE = 'bg-(--el-muted) text-(--el-text-strong)';
const LINK_IDLE = 'text-(--el-text-secondary) hover:bg-(--el-surface-soft)';

function NavLink({
  href,
  icon,
  active,
  onNavigate,
  children,
}: {
  href: string;
  icon: ReactNode;
  active: boolean;
  onNavigate: () => void;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={`${LINK_BASE} ${active ? LINK_ACTIVE : LINK_IDLE}`}
      onClick={onNavigate}
    >
      {icon}
      {children}
    </Link>
  );
}

/**
 * The shell's chrome and its content frame. At a wide viewport the sidebar
 * sits beside the content; at a narrow one the sidebar is hidden behind a
 * Menu control in a slim top bar, and opening it shows the same sidebar in
 * place of the content so the navigation stays reachable.
 */
export function AppShellNav({
  email,
  billingEnabled,
  children,
}: {
  email: string;
  billingEnabled: boolean;
  children: ReactNode;
}) {
  const t = useTranslations('shell');
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  return (
    <div className="flex min-h-screen flex-col bg-(--el-page-bg) text-(--el-page-text) md:flex-row">
      <header className="flex items-center justify-between border-b border-(--el-border) bg-(--el-surface) px-(--spacing-control-x-8) py-(--spacing-control-y-8) md:hidden">
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={t('nav.menu')}
            aria-expanded={open}
            aria-controls="app-shell-sidebar"
            onClick={() => setOpen((v) => !v)}
          >
            <Menu aria-hidden="true" className="h-4 w-4" />
          </Button>
          <span className="text-sm font-semibold text-(--el-text-strong)">{t('brand')}</span>
        </div>
      </header>
      <aside
        id="app-shell-sidebar"
        className={`${open ? 'flex' : 'hidden'} w-full shrink-0 flex-col justify-between border-r border-(--el-border) bg-(--el-surface) p-(--spacing-control-x-8) md:flex md:w-[200px]`}
      >
        <div className="flex flex-col gap-4">
          <span className="hidden px-(--spacing-control-x-12) pt-2 text-sm font-semibold text-(--el-text-strong) md:block">
            {t('brand')}
          </span>
          <nav aria-label={t('nav.label')} className="flex flex-col gap-1">
            <NavLink
              href="/dashboard"
              icon={<Home aria-hidden="true" className="h-4 w-4" />}
              active={pathname === '/dashboard'}
              onNavigate={close}
            >
              {t('nav.home')}
            </NavLink>
            {billingEnabled ? (
              <NavLink
                href="/billing"
                icon={<CreditCard aria-hidden="true" className="h-4 w-4" />}
                active={pathname === '/billing'}
                onNavigate={close}
              >
                {t('nav.billing')}
              </NavLink>
            ) : null}
          </nav>
        </div>
        <div className="flex flex-col gap-1 border-t border-(--el-border) pt-2">
          <p className="truncate px-(--spacing-control-x-12) text-xs text-(--el-text-secondary)">
            {email}
          </p>
          <SignOutButton />
        </div>
      </aside>
      <main
        id="main"
        className={`${open ? 'hidden' : 'flex'} min-w-0 flex-1 flex-col gap-4 p-(--spacing-card-padding) md:flex`}
      >
        {children}
      </main>
    </div>
  );
}
