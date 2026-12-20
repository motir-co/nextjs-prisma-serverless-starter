import { readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TEST_INCLUDE } from '../vitest.config';

const TESTS_DIR = join(process.cwd(), 'tests');
const TEST_FILE_PATTERN = /\.test\.[^/]+$/;
const GLOB_SUFFIX = /\*\*\/\*\.test\.\{([^}]+)\}$/;

/** True when `file` (posix path from the repo root) matches one of the include globs. */
export function isCollected(file: string, includeGlobs: readonly string[]): boolean {
  return includeGlobs.some((glob) => {
    const [dir] = glob.split('**/');
    const extensions = GLOB_SUFFIX.exec(glob)?.[1]?.split(',') ?? [];
    return file.startsWith(dir ?? '') && extensions.some((ext) => file.endsWith(`.test.${ext}`));
  });
}

function listFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? listFiles(full) : [full];
  });
}

describe('test lane guard', () => {
  it('collects every tests/**/*.test.* file', () => {
    const uncollected = listFiles(TESTS_DIR)
      .map((f) => relative(process.cwd(), f).split(sep).join('/'))
      .filter((f) => TEST_FILE_PATTERN.test(f) && !f.includes('/e2e/'))
      .filter((f) => !isCollected(f, TEST_INCLUDE));
    expect(uncollected).toEqual([]);
  });

  it('can fail: an unmatched extension is reported as not collected', () => {
    expect(isCollected('tests/x.test.mts', TEST_INCLUDE)).toBe(false);
    expect(isCollected('tests/x.test.tsx', TEST_INCLUDE)).toBe(true);
    expect(isCollected('lib/x.test.ts', TEST_INCLUDE)).toBe(false);
  });
});
