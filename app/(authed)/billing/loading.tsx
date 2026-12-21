import { getTranslations } from 'next-intl/server';
import { Spinner } from '@/components/ui';

// Shown while the billing status loads.
export default async function BillingLoading() {
  const t = await getTranslations('billing');
  return (
    <>
      <h1 className="text-xl font-semibold text-(--el-text-strong)">{t('title')}</h1>
      <div role="status" className="flex items-center gap-2 text-sm text-(--el-text-secondary)">
        <Spinner />
        {t('loading')}
      </div>
    </>
  );
}
