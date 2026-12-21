'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { LogOut } from 'lucide-react';
import { Button } from '@/components/ui';
import { signOut } from '@/lib/auth/client';

/**
 * Signs out through the Better-Auth browser client (a plain form POST to
 * /api/auth/sign-out answers 415), then lands the browser on /sign-in. While
 * the call runs the button is pending and disabled.
 */
export function SignOutButton() {
  const t = useTranslations();
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function handleSignOut() {
    setPending(true);
    try {
      await signOut();
      router.replace('/sign-in');
      router.refresh();
    } catch {
      setPending(false);
    }
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      loading={pending}
      disabled={pending}
      leftIcon={pending ? undefined : <LogOut aria-hidden="true" className="h-4 w-4" />}
      onClick={handleSignOut}
    >
      {pending ? t('shell.signingOut') : t('common.signOut')}
    </Button>
  );
}
