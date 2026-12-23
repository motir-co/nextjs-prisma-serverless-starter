// Who may show this app inside a frame. Motir's app page does; any other site
// could draw its own page around a signed-in app and trick a person into clicking
// in it (clickjacking), so the browser is told to refuse everyone else.
//
// APP_FRAME_ANCESTORS replaces the list: space-separated origins, for a
// self-hosted Motir or for a site of your own that embeds the app.

const motirOrigin = 'https://app.motir.co';

/** The `Content-Security-Policy` value proxy.ts puts on every page. */
export function frameAncestorsPolicy(): string {
  const configured = process.env['APP_FRAME_ANCESTORS']?.trim();
  return `frame-ancestors 'self' ${configured || motirOrigin}`;
}
