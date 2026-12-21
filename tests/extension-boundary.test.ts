import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  checkExtensionBoundary,
  pathsUnder,
  type BoundaryInput,
} from './helpers/extension-boundary';

const ROOT = process.cwd();
const SOURCE_DIRS = ['app', 'components', 'lib', 'features', 'prisma'];
const SOURCE_FILE = /\.(ts|tsx|prisma)$/;
const LAYOUT = 'app/(authed)/(domain)/layout.tsx';

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const read = (path: string): string => readFileSync(join(ROOT, path), 'utf8');
const exists = (path: string): boolean => existsSync(join(ROOT, path));

function realInput(): BoundaryInput {
  const files = SOURCE_DIRS.filter(exists)
    .flatMap((dir) => walk(join(ROOT, dir)))
    .map((full) => relative(ROOT, full).split(sep).join('/'))
    .filter((path) => SOURCE_FILE.test(path))
    .map((path) => ({ path, content: read(path) }));
  const layout = read(LAYOUT);
  return {
    doc: read('EXTENSION_POINTS.md'),
    layoutHeader: layout
      .split('\n')
      .filter((l) => l.startsWith('//'))
      .join('\n'),
    files,
    exists,
  };
}

const firstLine = (path: string): string => read(path).split('\n')[0] ?? '';

describe('the extension-point boundary', () => {
  it('holds over the real tree and document', () => {
    expect(checkExtensionBoundary(realInput())).toEqual([]);
  });

  it('parses non-empty Allowed and Off limits lists that share no entry', () => {
    const { doc } = realInput();
    const allowed = pathsUnder(doc, 'Allowed');
    const off = pathsUnder(doc, 'Off limits');
    expect(allowed.length).toBeGreaterThan(0);
    expect(off.length).toBeGreaterThan(0);
    expect(allowed.filter((p) => off.includes(p))).toEqual([]);
  });

  it('marks every extension point and every off-limits schema in its header', () => {
    for (const path of ['prisma/schema/domain.prisma', LAYOUT, 'features/index.ts']) {
      expect(firstLine(path), path).toContain('EXTENSION POINT');
    }
    for (const path of ['prisma/schema/base.prisma', 'prisma/schema/billing.prisma']) {
      expect(firstLine(path), path).toContain('OFF LIMITS');
    }
  });

  it('leaves the domain layout a pass-through', () => {
    expect(read(LAYOUT)).toMatch(/return children;/);
  });

  it('no longer promises an inherited shell in either file', () => {
    expect(read('EXTENSION_POINTS.md')).not.toMatch(/inherit the app shell/);
    expect(read(LAYOUT)).not.toMatch(/inherit the app shell/);
  });
});

describe('the checker can fail', () => {
  const base = realInput();
  const bad = (patch: Partial<BoundaryInput>): string[] =>
    checkExtensionBoundary({ ...base, ...patch });

  it('reports a features file that imports the Stripe package', () => {
    const files = [
      ...base.files,
      { path: 'features/pay/actions.ts', content: "import Stripe from 'stripe';" },
    ];
    expect(bad({ files })).toContain(
      'features/pay/actions.ts imports the Stripe package outside the billing paths',
    );
  });

  it('reports a domain file that imports a billing module', () => {
    const files = [
      ...base.files,
      { path: 'features/pay/queries.ts', content: "import { x } from '@/lib/billing/status';" },
    ];
    expect(bad({ files })).toContain(
      'features/pay/queries.ts imports a billing module from domain code',
    );
  });

  it('reports a gateway variable read outside lib/llm', () => {
    const files = [
      ...base.files,
      { path: 'lib/other.ts', content: 'const t = process.env.LLM_GATEWAY_TOKEN;' },
    ];
    expect(bad({ files })).toContain('lib/other.ts reads a gateway variable outside lib/llm/');
  });

  it('ignores a comment that only names a gateway variable', () => {
    const files = [
      ...base.files,
      { path: 'lib/other.ts', content: '// LLM_GATEWAY_TOKEN lives in lib/llm' },
    ];
    expect(bad({ files })).toEqual([]);
  });

  it('reports an Allowed path absent from the tree', () => {
    const missing = (path: string): boolean => path !== 'features' && base.exists(path);
    expect(bad({ exists: missing })).toContain('Allowed path does not exist: features/**');
  });

  it('reports an Off limits path that neither exists nor is reserved', () => {
    const missing = (path: string): boolean => path !== 'proxy.ts' && base.exists(path);
    expect(bad({ exists: missing })).toContain(
      'Off limits path neither exists nor is marked reserved: proxy.ts',
    );
  });

  it('accepts a missing Off limits path the prose marks reserved', () => {
    const doc = base.doc.replace('- Auth: ', '- `proxy.ts` is reserved for later.\n- Auth: ');
    const missing = (path: string): boolean => path !== 'proxy.ts' && base.exists(path);
    expect(checkExtensionBoundary({ ...base, doc, exists: missing })).toEqual([]);
  });

  it('reports a path listed both Allowed and Off limits', () => {
    const doc = base.doc.replace('```text\nlib/auth/**', '```text\nfeatures/**\nlib/auth/**');
    expect(bad({ doc })).toContain('features/** is listed as both Allowed and Off limits');
  });

  it('reports empty lists', () => {
    expect(bad({ doc: '# nothing here' })).toEqual(
      expect.arrayContaining([
        'the Allowed list is empty or unparsed',
        'the Off limits list is empty or unparsed',
      ]),
    );
  });

  it('reports a document that still promises an inherited shell', () => {
    const doc = `${base.doc}\nDomain screens inherit the app shell.\n`;
    expect(bad({ doc })).toContain(
      'EXTENSION_POINTS.md still says domain screens inherit the app shell',
    );
  });

  it('reports a layout header with no conditional rule', () => {
    expect(bad({ layoutHeader: '// Domain screens go here.' })).toContain(
      'the domain layout header does not state the conditional shell rule',
    );
  });
});
