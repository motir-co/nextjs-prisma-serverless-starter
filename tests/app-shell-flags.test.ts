import { describe, expect, it } from 'vitest';
import { isAppShellEnabled, isBillingEnabled } from '@/lib/app-shell/flags';

describe('isAppShellEnabled', () => {
  it('is true only for the exact string true', () => {
    expect(isAppShellEnabled({ APP_SHELL_ENABLED: 'true' })).toBe(true);
  });

  it.each([undefined, '', 'false', 'TRUE', '1', 'yes'])('is false for %j', (value) => {
    expect(isAppShellEnabled({ APP_SHELL_ENABLED: value })).toBe(false);
  });

  it('is false when the variable is absent', () => {
    expect(isAppShellEnabled({})).toBe(false);
  });

  it('is independent of the billing flag', () => {
    expect(isAppShellEnabled({ BILLING_ENABLED: 'true' })).toBe(false);
  });

  it('reads process.env by default', () => {
    const before = process.env['APP_SHELL_ENABLED'];
    process.env['APP_SHELL_ENABLED'] = 'true';
    try {
      expect(isAppShellEnabled()).toBe(true);
    } finally {
      if (before === undefined) delete process.env['APP_SHELL_ENABLED'];
      else process.env['APP_SHELL_ENABLED'] = before;
    }
  });
});

describe('isBillingEnabled', () => {
  it('is true only for the exact string true', () => {
    expect(isBillingEnabled({ BILLING_ENABLED: 'true' })).toBe(true);
  });

  it.each([undefined, '', 'false', 'TRUE', '1', 'yes'])('is false for %j', (value) => {
    expect(isBillingEnabled({ BILLING_ENABLED: value })).toBe(false);
  });

  it('is independent of the shell flag', () => {
    expect(isBillingEnabled({ APP_SHELL_ENABLED: 'true' })).toBe(false);
  });

  it('reads process.env by default', () => {
    const before = process.env['BILLING_ENABLED'];
    process.env['BILLING_ENABLED'] = 'true';
    try {
      expect(isBillingEnabled()).toBe(true);
    } finally {
      if (before === undefined) delete process.env['BILLING_ENABLED'];
      else process.env['BILLING_ENABLED'] = before;
    }
  });
});
