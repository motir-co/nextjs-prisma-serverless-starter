// The one reader of the two feature flags the signed-in surface depends on.
// Nothing else in the app reads either variable: the billing code imports
// isBillingEnabled from here rather than reading the environment again.
//
// Both compare against the exact string 'true' (not a truthy parse), so '1',
// 'TRUE', 'yes' and 'false' are all off. An env object can be passed so tests
// never touch process.env.

export type FlagEnv = Record<string, string | undefined>;

/**
 * True only when APP_SHELL_ENABLED is exactly 'true'. Off by default: a fresh
 * clone gets the shell-less landing, and an app with more than one destination
 * sets the variable to true.
 */
export function isAppShellEnabled(env: FlagEnv = process.env): boolean {
  return env['APP_SHELL_ENABLED'] === 'true';
}

/** True only when BILLING_ENABLED is exactly 'true'. Independent of the shell flag. */
export function isBillingEnabled(env: FlagEnv = process.env): boolean {
  return env['BILLING_ENABLED'] === 'true';
}
