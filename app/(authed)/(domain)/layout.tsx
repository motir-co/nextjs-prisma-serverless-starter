// EXTENSION POINT — domain screens go in this route group.
//
// Pages under app/(authed)/(domain)/** sit inside the (authed) gate (proxy.ts)
// and render inside the app shell only when the app has more than one
// destination; an app with one destination has no shell and the screen renders
// directly on the page. This layout only passes children through. See EXTENSION_POINTS.md for the allowed and
// off-limits paths.
export default function DomainLayout({ children }: { children: React.ReactNode }) {
  return children;
}
