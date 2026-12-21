// The signed-in landing at /dashboard, shown inside the (authed) frame (the
// app shell when the app has more than one destination, otherwise directly on
// the page). Replace the extension area with the app's own screens.

import { Puzzle } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { EmptyState, SectionLabel } from '@/components/ui';
import { getSession } from '@/lib/auth';

export default async function DashboardPage() {
  const session = await getSession();
  const t = await getTranslations('shell.landing');

  return (
    <>
      <div>
        <h1 className="text-xl font-semibold text-(--el-text-strong)">{t('title')}</h1>
        <p className="text-sm text-(--el-text-secondary)">
          {t.rich('signedInAs', {
            email: session?.user.email ?? '',
            strong: (chunks) => <strong>{chunks}</strong>,
          })}
        </p>
      </div>
      <section>
        <SectionLabel label={t('section')} />
        <EmptyState
          className="border-0 bg-transparent"
          icon={<Puzzle aria-hidden="true" className="h-6 w-6" />}
          title={t('extensionTitle')}
          description={t('extensionBody')}
        />
      </section>
    </>
  );
}
