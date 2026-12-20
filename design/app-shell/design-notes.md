# App shell and billing page — design notes

| Surface                     | Mock                                                                 | Panels  |
| --------------------------- | -------------------------------------------------------------------- | ------- |
| App shell (landing, states) | [`app-shell-and-billing.mock.html`](app-shell-and-billing.mock.html) | 1 to 8  |
| Billing page (flag-gated)   | [`app-shell-and-billing.mock.html`](app-shell-and-billing.mock.html) | 9 to 19 |

Both are built only from `@motir/design-system`, through the starter's `@/components/ui` barrel, with the semantic `--el-*` colour tokens and the element shape tokens (`--radius-*`, `--spacing-*`, `--height-*`, `--shadow-*`). No primitive is redrawn.

## No header or navigation primitive exists

`@motir/design-system` exports no header, sidebar or nav component (checked in `components/ui/index.ts` and the package's exports at 0.24.1). The shell frame is therefore composed from tokens:

- The whole right side is the app, as in Motir: the content area uses the full remaining width, and inside it nothing is boxed in a bordered or carded panel. Headings, the subscription status, the empty states and actions sit directly on the page background. The `EmptyState` and `ErrorState` blocks render as plain centred content without their card surface.
- No panel around the app: the shell is the page itself. The sidebar runs flush to the left edge at full height and the content fills the rest of the width; there is no bordered, rounded or carded wrapper around the app. Each board panel draws the shell edge to edge, separated from its caption only by whitespace.
- Left sidebar (as in Motir): an `<aside>` 200px wide with `bg-(--el-surface)` and `border-r border-(--el-border)`, padded `--spacing-control-x-8`. It holds the brand (`shell.brand`) at the top, the navigation under it, and at the bottom, above a `border-t`, the signed-in email (`--el-text-secondary`, truncated) and sign-out.
- Navigation: a `<nav aria-label>` of vertical links, each `h-(--height-control-32) rounded-(--radius-control) px-(--spacing-control-x-12)` with a leading lucide icon. Active item: `aria-current="page"`, `bg-(--el-muted) text-(--el-text-strong)`. Inactive: `text-(--el-text-secondary)`, hover `bg-(--el-surface-soft)`. Focus: 2px outline in `--focus-ring-color`.
- Content area: `<main>` beside the sidebar, padded with `--spacing-card-padding`.
- Sign-out: `Button variant="ghost" size="sm"` with a `LogOut` icon in a `<form>` posting to `/api/auth/sign-out`; pending uses `loading` and `disabled`.
- Narrow viewport: the sidebar is hidden. A slim top bar holds a `Button variant="ghost" size="sm"` (menu icon, `aria-label`, `aria-expanded`) and the brand; the button opens the same sidebar (nav, email, sign-out) in place of the content.

Do not add a shell primitive to the package for this; compose it in the starter.

## Access path

- Shell: `/sign-in` (unchanged), then `proxy.ts` gates the `(authed)` group and the person lands on Home. An expired or missing session keeps the existing redirect to `/sign-in`; nothing new is drawn.
- Billing: the Billing entry exists in the left navigation only when the billing flag is on. With the flag off the entry and the billing card are absent, with no gap. `/billing` with the flag off answers with the not-available page (panel 9), reachable only by typing the address, never from navigation.

## Strings (next-intl keys)

Every visible string is a key, with its English text. Add each to `messages/en.json` and request a translation for every locale the starter ships (`messages/zh.json` today). Reuse `common.signOut` ("Sign out") for the sign-out label.

| Key                            | English                                                                                                       |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| `shell.brand`                  | App                                                                                                           |
| `shell.nav.label`              | Main navigation                                                                                               |
| `shell.nav.home`               | Home                                                                                                          |
| `shell.nav.billing`            | Billing                                                                                                       |
| `shell.nav.menu`               | Menu                                                                                                          |
| `shell.signingOut`             | Signing out…                                                                                                  |
| `shell.landing.title`          | Welcome                                                                                                       |
| `shell.landing.signedInAs`     | Signed in as `<strong>{email}</strong>`                                                                       |
| `shell.landing.section`        | Your app                                                                                                      |
| `shell.landing.extensionTitle` | Your screens appear here                                                                                      |
| `shell.landing.extensionBody`  | Add screens under app/(authed)/(domain) and features under features/. See EXTENSION_POINTS.md.                |
| `billing.title`                | Billing                                                                                                       |
| `billing.subscription`         | Subscription                                                                                                  |
| `billing.status.none`          | No subscription                                                                                               |
| `billing.status.trialing`      | Trial                                                                                                         |
| `billing.status.active`        | Active                                                                                                        |
| `billing.status.pastDue`       | Payment past due                                                                                              |
| `billing.status.incomplete`    | Incomplete                                                                                                    |
| `billing.status.canceled`      | Canceled                                                                                                      |
| `billing.summary.none`         | No subscription yet. Start checkout to subscribe. You can manage or cancel any time from the customer portal. |
| `billing.summary.trialing`     | Trial ends on {date}. Renews on {date}.                                                                       |
| `billing.summary.active`       | Renews on {date}.                                                                                             |
| `billing.summary.pastDue`      | Your last payment failed. Update your payment method to keep your subscription.                               |
| `billing.summary.incomplete`   | Your checkout was not completed. Finish checkout to activate your subscription.                               |
| `billing.summary.canceled`     | Your subscription ended on {date}.                                                                            |
| `billing.startCheckout`        | Start checkout                                                                                                |
| `billing.finishCheckout`       | Finish checkout                                                                                               |
| `billing.manage`               | Manage billing                                                                                                |
| `billing.updatePayment`        | Update payment method                                                                                         |
| `billing.openingCheckout`      | Opening checkout…                                                                                             |
| `billing.loading`              | Loading billing status                                                                                        |
| `billing.toast.success`        | Checkout complete. Your subscription is active.                                                               |
| `billing.toast.cancelled`      | Checkout cancelled. You were not charged.                                                                     |
| `billing.error.title`          | Couldn't open billing                                                                                         |
| `billing.error.body`           | Stripe didn't respond. Try again.                                                                             |
| `billing.retry`                | Try again                                                                                                     |
| `billing.notAvailable.title`   | Billing isn't available                                                                                       |
| `billing.notAvailable.body`    | Billing is turned off for this app.                                                                           |

## Primitives and tokens per element

| Element                                                | Primitive or token                                                                                                                                               |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Billing section, extension area                        | No `Card`: plain content on the page, heading `SectionLabel`; see the rule above                                                                                 |
| Extension-area empty state                             | `EmptyState` with a lucide `Puzzle` icon, no action                                                                                                              |
| Billing not available                                  | `EmptyState` with a lucide `ShieldAlert` icon, no action                                                                                                         |
| Loading billing status                                 | `Spinner` beside `--el-text-secondary` text, `role="status"`                                                                                                     |
| Subscription status chip                               | `Pill`: none `tone="neutral"`, trialing `severity="info"`, active `severity="success"`, past due and incomplete `severity="warning"`, canceled `tone="archived"` |
| Start checkout, Finish checkout, Update payment method | `Button variant="primary"`; while the session is created `loading` and `disabled`                                                                                |
| Manage billing                                         | `Button variant="secondary"`, opens the Stripe customer portal                                                                                                   |
| Checkout failed or portal failed                       | `ErrorState` with `retry`                                                                                                                                        |
| Return from Checkout                                   | `useToast`: success on `--el-tint-mint`, cancelled on `--el-tint-yellow`, text `--el-text-strong`                                                                |
| Secondary copy                                         | `--el-text-secondary` (AA on every surface); headings `--el-text-strong`                                                                                         |

## Billing state to what the page shows

The starter has no billing code today (no Stripe package in `package.json`), so no column holds subscription state. **This is an open input for the billing code card, not decided here.** It must provide a field, set by the webhook, that produces each of these six values; this design does not pick the schema.

| Stripe status | Chip             | Panel | Action                                   |
| ------------- | ---------------- | ----- | ---------------------------------------- |
| none          | No subscription  | 11    | Start checkout                           |
| `trialing`    | Trial            | 13    | Manage billing                           |
| `active`      | Active           | 14    | Manage billing                           |
| `past_due`    | Payment past due | 15    | Update payment method (opens the portal) |
| `incomplete`  | Incomplete       | 16    | Finish checkout                          |
| `canceled`    | Canceled         | 17    | Start checkout                           |

## Allocation to the code cards

- **App shell code card (MOTIR-8374)** GIVES: the left sidebar, navigation, landing and all shell states (panels 1 to 8). TAKES: the smoke page's session dump and inline styles are dropped.
- **Stripe billing code card (MOTIR-8375)** GIVES: the billing page and every state (panels 9 to 19), and the condition for the nav entry (flag on). TAKES: nothing.
- **Extension-points code card (MOTIR-8372)** GIVES: the wording of the extension-area region only (`shell.landing.extensionTitle`, `shell.landing.extensionBody`). TAKES: nothing.
