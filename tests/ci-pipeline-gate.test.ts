// ⚠️ THE PIPELINE SWITCH IS ONLY AS GOOD AS ITS LEAST-GATED JOB.
//
// The starter ships with its CI pipeline OFF: every job in `ci.yml` and
// `acceptance-tests.yml` is gated on the repository Actions variable
// `PIPELINE_ENABLED` (unset → skipped). A job added later without the gate would
// quietly start running CI on copies that are meant to start off, and a workflow
// file is not typechecked, linted or executed by any suite — so the property is
// asserted here or nowhere.
//
// WHAT IS DECIDED: a job is covered when its own job-level `if:` carries
// `vars.PIPELINE_ENABLED == 'true'`, or when it `needs` — transitively, within
// the same file — a job that does (a skipped dependency skips its dependents).
// The gate is matched TEXTUALLY, the way the other workflow guards in this
// directory match, not by evaluating the expression language: a condition that
// keeps the gate text but escapes it (`|| always()`) is outside what this decides.
//
// `acceptance`'s own `if:` line and `membership`'s pull-request short-circuit are
// pinned by `ci-acceptance-lane.test.ts` and are NOT re-pinned here.

import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const WORKFLOWS_DIR = path.join(process.cwd(), '.github/workflows');

/** Exactly the two workflow files the gate covers — by name, never a directory sweep. */
export const GATED_WORKFLOWS = ['ci.yml', 'acceptance-tests.yml'] as const;

export const GATE = "vars.PIPELINE_ENABLED == 'true'";
export const DRAFT_SKIP =
  "github.event_name != 'pull_request' || github.event.pull_request.draft == false";

const GATE_PATTERN = /(^|[^\w.])vars\.PIPELINE_ENABLED == 'true'/;

/** The workflow with its comment lines dropped — what the file DOES, not what it says. */
function codeOf(yaml: string): string {
  return yaml
    .split('\n')
    .filter((l) => !/^\s*#/.test(l))
    .join('\n');
}

/** Collapse every run of whitespace to one space and trim. */
function squash(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

const indentOf = (line: string): number => line.length - line.trimStart().length;

interface Job {
  readonly name: string;
  /** Whitespace-normalized job-level `if:` value, or null when the job has none. */
  readonly condition: string | null;
  /** The job ids named by the job-level `needs:`. */
  readonly needs: readonly string[];
}

/**
 * The jobs of a workflow, with their JOB-LEVEL `if:` and `needs:` only.
 *
 * Job keys sit at two spaces under `jobs:`; job-level keys at four. A step-level
 * `if:` sits deeper (`- if:` / eight spaces), so reading exactly four-space keys
 * is what keeps a gate inside a step from counting.
 */
export function parseJobs(yaml: string): Job[] {
  const lines = codeOf(yaml).split('\n');
  const jobsAt = lines.findIndex((l) => /^jobs:\s*$/.test(l));
  if (jobsAt === -1) return [];
  const body: string[] = [];
  for (const l of lines.slice(jobsAt + 1)) {
    // The next top-level key ends the `jobs:` mapping.
    if (l.trim() !== '' && indentOf(l) === 0) break;
    body.push(l);
  }

  const jobs: Job[] = [];
  let start = -1;
  const flush = (end: number): void => {
    if (start === -1) return;
    jobs.push(readJob(body[start]!.trim().replace(/:\s*$/, ''), body.slice(start + 1, end)));
  };
  body.forEach((l, i) => {
    if (indentOf(l) === 2 && /^ {2}\S.*:\s*$/.test(l)) {
      flush(i);
      start = i;
    }
  });
  flush(body.length);
  return jobs;
}

function readJob(name: string, lines: string[]): Job {
  let condition: string | null = null;
  const needs: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.trim() === '' || indentOf(line) !== 4) continue;
    // Continuation lines: everything deeper than the key (or blank) until the next sibling key.
    const continuation = (): string[] => {
      const out: string[] = [];
      for (let j = i + 1; j < lines.length; j++) {
        const next = lines[j]!;
        if (next.trim() !== '' && indentOf(next) <= 4 && !/^ {4}- /.test(next)) break;
        out.push(next);
      }
      return out;
    };
    const ifMatch = /^ {4}if:\s*(.*)$/.exec(line);
    if (ifMatch) {
      const rest = (ifMatch[1] ?? '').trim();
      const isBlock = /^[>|][+-]?\d*$/.test(rest);
      const parts = isBlock ? continuation() : [rest, ...continuation()];
      condition = squash(parts.join(' '))
        .replace(/^\$\{\{\s*/, '')
        .replace(/\s*\}\}$/, '');
      continue;
    }
    const needsMatch = /^ {4}needs:\s*(.*)$/.exec(line);
    if (needsMatch) {
      const rest = (needsMatch[1] ?? '').trim();
      if (rest.startsWith('[')) {
        needs.push(...rest.replace(/^\[|\]$/g, '').split(','));
      } else if (rest !== '') {
        needs.push(rest);
      } else {
        for (const item of continuation()) {
          const m = /^\s*-\s*(.+)$/.exec(item);
          if (m) needs.push(m[1]!);
        }
      }
    }
  }
  return {
    name,
    condition,
    needs: needs.map((n) => n.trim().replace(/^['"]|['"]$/g, '')).filter((n) => n !== ''),
  };
}

/** True when this job's own job-level `if:` carries the gate. */
export function carriesGate(job: Job): boolean {
  return job.condition !== null && GATE_PATTERN.test(job.condition);
}

/**
 * Every job that neither carries the gate nor `needs` — transitively, within the
 * same file — a job that does. A `needs` naming a job the file does not define is
 * offending, and a `needs` cycle terminates (a cycle never reaches a gate).
 */
export function ungatedJobs(yaml: string): string[] {
  const jobs = parseJobs(yaml);
  const byName = new Map(jobs.map((j) => [j.name, j]));
  const reachesGate = (job: Job, seen: Set<string>): boolean => {
    if (carriesGate(job)) return true;
    seen.add(job.name);
    return job.needs.some((n) => {
      const dep = byName.get(n);
      return dep !== undefined && !seen.has(n) && reachesGate(dep, seen);
    });
  };
  return jobs
    .filter((j) => j.needs.some((n) => !byName.has(n)) || !reachesGate(j, new Set()))
    .map((j) => j.name);
}

const read = (file: string): string => fs.readFileSync(path.join(WORKFLOWS_DIR, file), 'utf8');

describe('the committed workflows are gated on PIPELINE_ENABLED', () => {
  it('checks exactly ci.yml and acceptance-tests.yml', () => {
    expect([...GATED_WORKFLOWS]).toEqual(['ci.yml', 'acceptance-tests.yml']);
  });

  for (const file of GATED_WORKFLOWS) {
    it(`${file}: no job is left ungated`, () => {
      expect(ungatedJobs(read(file))).toEqual([]);
    });
  }

  describe('ci.yml: every job carries the gate in its own job-level if', () => {
    const jobs = new Map(parseJobs(read('ci.yml')).map((j) => [j.name, j]));

    it('has the six jobs, each carrying the gate itself', () => {
      expect([...jobs.keys()].sort()).toEqual([
        'build',
        'e2e',
        'lint',
        'scip',
        'typecheck',
        'unit',
      ]);
      for (const j of jobs.values()) expect(carriesGate(j), j.name).toBe(true);
    });

    for (const name of ['lint', 'typecheck', 'unit', 'build', 'scip']) {
      it(`${name} keeps its draft-skip condition beside the gate`, () => {
        const condition = jobs.get(name)?.condition ?? '';
        expect(condition).toContain(GATE);
        expect(condition).toContain(DRAFT_SKIP);
      });
    }

    it('e2e carries the gate alone (a draft is skipped through needs: build)', () => {
      expect(jobs.get('e2e')?.condition).toBe(GATE);
    });
  });

  describe('acceptance-tests.yml', () => {
    const jobs = new Map(parseJobs(read('acceptance-tests.yml')).map((j) => [j.name, j]));

    it('membership carries the gate with its draft-skip condition', () => {
      const condition = jobs.get('membership')?.condition ?? '';
      expect(condition).toContain(GATE);
      expect(condition).toContain(DRAFT_SKIP);
    });

    it('acceptance is covered through needs: membership, not by carrying the gate', () => {
      const acceptance = jobs.get('acceptance');
      expect(acceptance?.needs).toEqual(['membership']);
      expect(carriesGate(acceptance!)).toBe(false);
    });
  });

  for (const file of GATED_WORKFLOWS) {
    it(`can fail: a job appended to ${file} with no gate and no gated needs is reported`, () => {
      const appended = `${read(file)}\n  stray:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n`;
      expect(ungatedJobs(appended)).toEqual(['stray']);
    });
  }
});

describe('ungatedJobs — the guard fires', () => {
  const wf = (jobs: string): string => `name: x\non: push\njobs:\n${jobs}`;

  it('reports a job with neither if nor needs', () => {
    expect(ungatedJobs(wf('  a:\n    runs-on: x\n'))).toEqual(['a']);
  });

  it('reports a job whose needs chain bottoms out at ungated jobs', () => {
    const yaml = wf('  a:\n    runs-on: x\n  b:\n    needs: a\n    runs-on: x\n');
    expect(ungatedJobs(yaml)).toEqual(['a', 'b']);
  });

  it('does not count a gate that only appears on a comment line', () => {
    const yaml = wf(`  a:\n    # if: ${GATE}\n    runs-on: x\n`);
    expect(ungatedJobs(yaml)).toEqual(['a']);
  });

  it('does not count a gate in a step-level if', () => {
    const yaml = wf(
      `  a:\n    runs-on: x\n    steps:\n      - run: echo\n        if: ${GATE}\n      - if: ${GATE}\n        run: echo\n`,
    );
    expect(ungatedJobs(yaml)).toEqual(['a']);
  });

  it('does not count a wrong-polarity condition', () => {
    expect(
      ungatedJobs(wf("  a:\n    if: vars.PIPELINE_ENABLED != 'true'\n    runs-on: x\n")),
    ).toEqual(['a']);
    expect(
      ungatedJobs(wf("  a:\n    if: vars.PIPELINE_ENABLED == 'false'\n    runs-on: x\n")),
    ).toEqual(['a']);
  });

  it('reports a needs naming a job the file does not define', () => {
    const yaml = wf(
      `  a:\n    if: ${GATE}\n    runs-on: x\n  b:\n    needs: [a, ghost]\n    runs-on: x\n`,
    );
    expect(ungatedJobs(yaml)).toEqual(['b']);
  });

  it('terminates on a needs cycle and reports both jobs', () => {
    const yaml = wf('  a:\n    needs: b\n    runs-on: x\n  b:\n    needs: a\n    runs-on: x\n');
    expect(ungatedJobs(yaml)).toEqual(['a', 'b']);
  });

  it('does not cover a job through a gated job of another workflow file', () => {
    // `needs` resolves within one file: a name defined only elsewhere is unknown here.
    const other = wf(`  build:\n    if: ${GATE}\n    runs-on: x\n`);
    expect(ungatedJobs(other)).toEqual([]);
    expect(ungatedJobs(wf('  e2e:\n    needs: build\n    runs-on: x\n'))).toEqual(['e2e']);
  });
});

describe('ungatedJobs — no false positives', () => {
  const wf = (jobs: string): string => `name: x\non: push\njobs:\n${jobs}`;
  const gated = `  a:\n    if: ${GATE}\n    runs-on: x\n`;

  it('accepts a job needing a gated job directly', () => {
    expect(ungatedJobs(wf(`${gated}  b:\n    needs: a\n    runs-on: x\n`))).toEqual([]);
  });

  it('follows needs transitively', () => {
    const yaml = wf(
      `${gated}  b:\n    needs: a\n    runs-on: x\n  c:\n    needs: b\n    runs-on: x\n`,
    );
    expect(ungatedJobs(yaml)).toEqual([]);
  });

  it('reads all three needs spellings, a gated member covering the dependent', () => {
    const scalar = wf(`${gated}  b:\n    needs: a\n    runs-on: x\n`);
    const flow = wf(`${gated}  z:\n    runs-on: x\n  b:\n    needs: [z, a]\n    runs-on: x\n`);
    const block = wf(`${gated}  b:\n    needs:\n      - a\n    runs-on: x\n`);
    expect(ungatedJobs(scalar)).toEqual([]);
    // z is itself ungated; b is covered through its gated member a.
    expect(ungatedJobs(flow)).toEqual(['z']);
    expect(ungatedJobs(block)).toEqual([]);
    expect(parseJobs(block).find((j) => j.name === 'b')?.needs).toEqual(['a']);
    expect(parseJobs(flow).find((j) => j.name === 'b')?.needs).toEqual(['z', 'a']);
  });

  it('reads a gate carried on a folded or literal block-scalar if', () => {
    const folded = wf(
      `  a:\n    if: >-\n      vars.PIPELINE_ENABLED == 'true' &&\n      github.event_name == 'push'\n    runs-on: x\n`,
    );
    const literal = wf(`  a:\n    if: |\n      vars.PIPELINE_ENABLED == 'true'\n    runs-on: x\n`);
    expect(ungatedJobs(folded)).toEqual([]);
    expect(ungatedJobs(literal)).toEqual([]);
  });

  it('reads a gate wrapped in an expression delimiter', () => {
    expect(ungatedJobs(wf(`  a:\n    if: \${{ ${GATE} }}\n    runs-on: x\n`))).toEqual([]);
  });

  it('stops reading jobs at the next top-level key', () => {
    const yaml = `${wf(gated)}other:\n  ghost:\n    runs-on: x\n`;
    expect(ungatedJobs(yaml)).toEqual([]);
  });
});
