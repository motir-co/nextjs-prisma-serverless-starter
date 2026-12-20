// EXTENSION POINT — domain features go in this folder.
//
// Layout: features/<feature-name>/{actions.ts,queries.ts,components/}. Each
// feature owns its own folder; re-export a feature here only if another
// feature needs it. Reach the database through lib/db.ts, take strings from
// next-intl, and build UI from @motir/design-system. See EXTENSION_POINTS.md.
export {};
