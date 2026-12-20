// EXTENSION POINT — domain screens go in this route group.
//
// Pages under app/(authed)/(domain)/** sit inside the (authed) gate (proxy.ts)
// and inherit the app shell from app/(authed)/layout.tsx. This layout only
// passes children through. See EXTENSION_POINTS.md for the allowed and
// off-limits paths.
export default function DomainLayout({ children }: { children: React.ReactNode }) {
  return children;
}
