// Where the browser goes when the person presses a billing button.
//
// Stripe refuses to be shown in a frame, so when the app itself is in one
// (Motir's app page shows a built app that way) Stripe needs a tab of its own.
// A browser opens a tab only while it handles the press, and Stripe's address
// arrives later, from a request. So the tab is opened empty first, and sent to
// Stripe when the address is known.

export interface BillingDestination {
  /** Whether Stripe gets a tab of its own, so this page stays where it is. */
  ownTab: boolean;
  go: (url: string) => void;
  /** Nothing to show after all: takes the empty tab away again. */
  abandon: () => void;
}

/**
 * Call it in the click handler, BEFORE any `await`. Returns null when the
 * browser refused to open a tab.
 */
export function openBillingDestination(): BillingDestination | null {
  if (window.self === window.top) {
    return { ownTab: false, go: (url) => window.location.assign(url), abandon: () => {} };
  }
  // `noopener` would return null here, and then nothing could send the tab on.
  // Clearing `opener` keeps Stripe's page from reaching back into the app.
  const tab = window.open('', '_blank');
  if (!tab) return null;
  tab.opener = null;
  return {
    ownTab: true,
    go: (url) => tab.location.replace(url),
    abandon: () => tab.close(),
  };
}
