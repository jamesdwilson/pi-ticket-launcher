import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../bin/pi-tickets.mjs', import.meta.url));
const repo = 'example/paper-kites';
const action = {
  repo,
  verified: true,
  kind: 'action',
  issue: 42,
  at: '2026-01-12T08:00:00Z',
};

/** @param {import('node:test').TestContext} t Owns the temporary evidence file. */
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'progress-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  // Pin only the subprocess clock to test the exact five-hour boundary.
  await writeFile(
    join(dir, 'clock.cjs'),
    "Date.now = () => Date.parse('2026-01-12T13:00:00Z');",
  );
  /** @param {unknown} rows Evidence to serialize. @param {...string} args Additional CLI arguments. */
  return async (rows, ...args) => {
    await writeFile(join(dir, 'input.json'), JSON.stringify(rows));
    return spawnSync(
      process.execPath,
      ['-r', './clock.cjs', cli, 'progress', repo, 'input.json', ...args],
      { cwd: dir, encoding: 'utf8', timeout: 5000, env: { PATH: dir } },
    );
  };
}

test('first check measures the newest verified repository action, not checks', async (t) => {
  const run = await fixture(t);
  const ignored = [
    { ...action, kind: 'check', at: '2026-01-12T12:59:00Z' },
    { ...action, repo: 'other/paper-kites', at: 'invalid' },
    { ...action, verified: false, at: '2026-01-12T12:59:00Z' },
  ];
  const rows = [
    { ...action, repo: repo.toUpperCase() },
    { ...action, issue: 2, at: '2026-01-11T22:00:00Z' },
    ...ignored,
  ];
  const first = await run(rows);
  assert.equal(first.status, 0, first.stderr);
  const expected = {
    repo,
    observedAt: '2026-01-12T13:00:00.000Z',
    staleMinutes: 300,
    latestAction: { issue: 42, at: action.at },
    ageMs: 18_000_000,
    status: 'stale',
  };
  assert.deepEqual(JSON.parse(first.stdout), expected);
  const relaxed = await run(rows, '301');
  assert.deepEqual(JSON.parse(relaxed.stdout), {
    ...expected,
    staleMinutes: 301,
    status: 'recent',
  });
  const empty = await run(ignored);
  assert.deepEqual(JSON.parse(empty.stdout), {
    ...expected,
    latestAction: null,
    ageMs: null,
    status: 'unknown',
  });
});

test('bad evidence and invalid thresholds never produce an assessment', async (t) => {
  const run = await fixture(t);
  for (const row of [
    { ...action, at: '2026-01-12T13:00:00.001Z' },
    { ...action, at: '2025-02-30T00:00:00Z' },
    { ...action, verified: 'true' },
    { ...action, issue: 0 },
  ]) {
    const result = await run([action, row]);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
  }
  for (const minutes of ['0', '0.5', '9007199254740992'])
    assert.equal((await run([], minutes)).status, 2);
});
