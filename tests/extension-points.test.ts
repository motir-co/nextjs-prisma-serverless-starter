import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const DOC = readFileSync(join(ROOT, 'EXTENSION_POINTS.md'), 'utf8');

/** The paths in the fenced block under a `## <heading>` section. */
function pathsUnder(heading: string): string[] {
  const section = DOC.split(/^## /m).find((s) => s.startsWith(heading)) ?? '';
  const block = /```text\n([\s\S]*?)```/.exec(section)?.[1] ?? '';
  return block.split('\n').filter(Boolean);
}

const stripGlob = (p: string): string => p.replace(/\/\*\*$/, '');

describe('EXTENSION_POINTS.md', () => {
  it('lists allowed paths that all exist in the repo', () => {
    const allowed = pathsUnder('Allowed');
    expect(allowed.length).toBeGreaterThan(0);
    for (const path of allowed) expect(existsSync(join(ROOT, stripGlob(path))), path).toBe(true);
  });

  it('lists auth, billing and design-system code as off limits', () => {
    const off = pathsUnder('Off limits');
    for (const path of ['lib/auth/**', 'app/(auth)/**', 'proxy.ts', 'prisma/schema/base.prisma']) {
      expect(off).toContain(path);
    }
    for (const path of ['lib/billing/**', 'app/api/billing/**', 'app/(authed)/billing/**']) {
      expect(off).toContain(path);
    }
    expect(off).toContain('components/ui/**');
  });

  it('states the new-migration rule and forbids reset, db push and edits', () => {
    expect(DOC).toMatch(/\*\*new\*\* migration/);
    expect(DOC).toContain('Never run `prisma migrate reset`');
    expect(DOC).toContain('Never run `prisma db push`');
    expect(DOC).toContain('Never edit a migration that already exists');
  });

  it('marks every extension point and the off-limits schema with a header', () => {
    const marked = [
      'prisma/schema/domain.prisma',
      'app/(authed)/(domain)/layout.tsx',
      'features/index.ts',
    ];
    for (const file of marked) {
      expect(readFileSync(join(ROOT, file), 'utf8').split('\n')[0]).toContain('EXTENSION POINT');
    }
    expect(readFileSync(join(ROOT, 'prisma/schema/base.prisma'), 'utf8')).toMatch(
      /^\/\/ OFF LIMITS/,
    );
    expect(existsSync(join(ROOT, 'prisma/schema.prisma'))).toBe(false);
  });
});
