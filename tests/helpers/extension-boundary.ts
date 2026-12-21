// The extension-point boundary checker. A pure function over text and a
// path-existence callback, so a test can hand it synthetic bad input and watch
// it fail without writing anything to the repo.

export interface SourceFile {
  /** Posix path from the repo root. */
  path: string;
  content: string;
}

export interface BoundaryInput {
  /** The text of EXTENSION_POINTS.md. */
  doc: string;
  /** The header comment of app/(authed)/(domain)/layout.tsx. */
  layoutHeader: string;
  /** Every source file under app/, components/, lib/, features/ and prisma/. */
  files: SourceFile[];
  /** True when a file or directory exists at that repo-relative path. */
  exists: (path: string) => boolean;
}

/** The one path exempt from the existence check: a package, not a repo path. */
const DESIGN_SYSTEM_ENTRY = '@motir/design-system';
const INHERITED_SHELL = /inherit the app shell/i;
const CONDITIONAL_SHELL = /only when the app has more than one destination/i;

const STRIPE_HOMES = [
  'lib/billing/',
  'app/api/billing/',
  'app/(authed)/billing/',
  'components/BillingPanel.tsx',
];
const GATEWAY_HOME = 'lib/llm/';
const DOMAIN_HOMES = ['features/', 'app/(authed)/(domain)/', 'app/api/domain/'];

const STRIPE_IMPORT = /(?:from\s+|require\(\s*|import\(\s*)['"]stripe['"]/;
const GATEWAY_VARIABLE = /LLM_GATEWAY_(?:BASE_URL|TOKEN)/;
const BILLING_IMPORT =
  /from\s+['"](?:@\/(?:lib\/billing|app\/api\/billing|components\/BillingPanel)|(?:\.{1,2}\/)+(?:lib\/billing|components\/BillingPanel))/;

/** The paths in the fenced text block under `## <heading>`. */
export function pathsUnder(doc: string, heading: string): string[] {
  const section = doc.split(/^## /m).find((s) => s.startsWith(heading)) ?? '';
  const block = /```text\n([\s\S]*?)```/.exec(section)?.[1] ?? '';
  return block.split('\n').filter(Boolean);
}

const stripGlob = (path: string): string => path.replace(/\/\*\*$/, '');

const startsWithAny = (path: string, homes: string[]): boolean =>
  homes.some((home) => path.startsWith(home));

/** Source lines with line comments and block-comment lines dropped. */
function codeLines(content: string): string[] {
  return content.split('\n').filter((line) => !/^\s*(\/\/|\/?\*)/.test(line));
}

/** A header comment as one line of plain words, so a wrapped sentence still matches. */
export function flattenComment(text: string): string {
  return text
    .split('\n')
    .map((line) => line.replace(/^\s*(\/\/|\/?\*+\/?)\s?/, ''))
    .join(' ')
    .replace(/\s+/g, ' ');
}

function checkLists(input: BoundaryInput): string[] {
  const allowed = pathsUnder(input.doc, 'Allowed');
  const off = pathsUnder(input.doc, 'Off limits');
  const out: string[] = [];
  if (allowed.length === 0) out.push('the Allowed list is empty or unparsed');
  if (off.length === 0) out.push('the Off limits list is empty or unparsed');
  for (const path of allowed.filter((p) => off.includes(p))) {
    out.push(`${path} is listed as both Allowed and Off limits`);
  }
  for (const path of allowed.filter((p) => !input.exists(stripGlob(p)))) {
    out.push(`Allowed path does not exist: ${path}`);
  }
  for (const path of off) {
    if (path === DESIGN_SYSTEM_ENTRY || input.exists(stripGlob(path))) continue;
    const reserved = input.doc.split('\n').some((l) => l.includes(path) && /reserved/i.test(l));
    if (!reserved) out.push(`Off limits path neither exists nor is marked reserved: ${path}`);
  }
  return out;
}

function checkWording(input: BoundaryInput): string[] {
  const docText = flattenComment(input.doc);
  const header = flattenComment(input.layoutHeader);
  const out: string[] = [];
  for (const [name, text] of [
    ['EXTENSION_POINTS.md', docText],
    ['the domain layout header', header],
  ] as const) {
    if (INHERITED_SHELL.test(text))
      out.push(`${name} still says domain screens inherit the app shell`);
    if (!CONDITIONAL_SHELL.test(text))
      out.push(`${name} does not state the conditional shell rule`);
  }
  return out;
}

function checkContainment(files: SourceFile[]): string[] {
  const out: string[] = [];
  for (const { path, content } of files) {
    const lines = codeLines(content);
    const any = (re: RegExp): boolean => lines.some((l) => re.test(l));
    if (any(STRIPE_IMPORT) && !startsWithAny(path, STRIPE_HOMES)) {
      out.push(`${path} imports the Stripe package outside the billing paths`);
    }
    if (any(GATEWAY_VARIABLE) && !path.startsWith(GATEWAY_HOME)) {
      out.push(`${path} reads a gateway variable outside lib/llm/`);
    }
    if (any(BILLING_IMPORT) && startsWithAny(path, DOMAIN_HOMES)) {
      out.push(`${path} imports a billing module from domain code`);
    }
  }
  return out;
}

/** Every way the tree and EXTENSION_POINTS.md disagree; empty when they agree. */
export function checkExtensionBoundary(input: BoundaryInput): string[] {
  return [...checkLists(input), ...checkWording(input), ...checkContainment(input.files)];
}
