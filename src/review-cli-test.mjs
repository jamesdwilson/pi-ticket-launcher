import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../bin/pi-tickets.mjs', import.meta.url));
const repo = 'example/paper-kites';
/**
 * Build an issue for the fake GraphQL response, with no blockers by default.
 * @param {number} number Issue number in the fixture repository.
 * @param {...string} labels Label names as returned by GitHub.
 */
const issue = (number, ...labels) => ({
  number,
  updatedAt: '2024-01-01T00:00:00Z',
  url: `https://github.com/${repo}/issues/${number}`,
  labels: {
    totalCount: labels.length,
    nodes: labels.map((name) => ({ name })),
  },
  blockedBy: { totalCount: 0, nodes: [] },
});

/**
 * Run the real CLI against fake gh in a fresh directory for each scenario.
 * Replacing issues.json changes the next read without touching saved review state.
 * @param {import('node:test').TestContext} t Owns cleanup even when assertions fail.
 */
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'ticket-review-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(
    join(dir, 'gh'),
    `#!/usr/bin/env node
const fs = require('node:fs');
fs.appendFileSync('reads.log', process.argv[2] + '\\n');
const rows = JSON.parse(fs.readFileSync('issues.json'));
if (process.env.GH_HOST !== 'github.com') process.exit(9);
if (rows === null) { console.error('HTTP 503'); process.exit(1); }
if (process.argv[2] === 'project') {
  const items = rows.map(x => ({content: {type: 'Issue', repository: 'example/paper-kites', number: x.number}, status: 'Ready'}));
  console.log(JSON.stringify({items, totalCount: items.length}));
} else if (process.argv[2] === 'api') {
  console.log(JSON.stringify({data: {repository: {issues: {nodes: rows, totalCount: rows.length, pageInfo: {hasNextPage: false}}}}}));
} else process.exit(9);
`,
    { mode: 0o700 },
  );
  // Give review a deliberately wrong ambient host: it must pin its own source.
  /** @param {...string} args User-facing CLI arguments. */
  const call = (...args) =>
    spawnSync(process.execPath, [cli, ...args], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 5000,
      env: {
        ...process.env,
        PI_TICKET_INVENTORIES: join(dir, 'inventories.json'),
        PATH: `${dir}:${process.env.PATH}`,
        GH_HOST: args[0] === 'review' ? 'tickets.invalid' : 'github.com',
      },
    });
  /** @param {...string} scope Override the default repo and board for mismatch tests. */
  const scan = (...scope) =>
    call(
      'review',
      'scan',
      'review.json',
      ...(scope.length ? scope : [repo, '3']),
    );
  /** @param {string} token Acknowledgment token from a prior scan. */
  const resolve = (token) =>
    call('review', 'resolve', 'review.json', repo, '3', token);
  const inventories = {
    1: {
      url: issue(1).url,
      revision: issue(1).updatedAt,
      complete: true,
      criteria: [
        {
          id: 'first sample',
          state: 'blocked',
          blocker: 'requires material approval',
        },
      ],
    },
    2: {
      url: issue(2).url,
      revision: issue(2).updatedAt,
      complete: true,
      criteria: [{ id: 'second sample', state: 'open' }],
    },
  };
  await writeFile(join(dir, 'inventories.json'), JSON.stringify(inventories));
  return {
    /** @param {ReturnType<typeof issue>[] | null} rows Null simulates an outage, not an empty list. */
    set: (rows) => writeFile(join(dir, 'issues.json'), JSON.stringify(rows)),
    scan,
    resolve,
    batch: () => call('review', 'batch', repo, '3', '1', '2'),
    reads: async () => (await readFile(join(dir, 'reads.log'), 'utf8')).trim().split('\n').sort(),
    state: () => readFile(join(dir, 'review.json'), 'utf8'),
    /** @param {unknown} data Reviewed inventories for the next fresh read. */
    inventory: (data) =>
      writeFile(join(dir, 'inventories.json'), JSON.stringify(data)),
    preview: () => call('preview', repo),
    open: () => call('open', repo),
  };
}

/**
 * Decode successful output without swallowing the CLI's error message on failure.
 * @param {import('node:child_process').SpawnSyncReturns<string>} result CLI result in UTF-8.
 */
function output(result) {
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test('batch compares scopes on one board read and one issue page; the next batch reads again', async (t) => {
  const f = await fixture(t);
  const one = issue(1), two = issue(2);
  const inventories = Object.fromEntries([one, two].map((row) => [row.number, {
    url: row.url, revision: row.updatedAt, complete: true,
    criteria: [{ id: 'render', state: 'open' }],
  }]));
  await f.set([one, two]);
  await f.inventory(inventories);
  const first = output(f.batch());
  assert.equal(first.board.next.id, '1');
  assert.equal(first.issues['1'].next.id, '1');
  assert.deepEqual(first.issues['2'].next, { id: '2', url: two.url, work: ['render'] });
  assert.deepEqual(await f.reads(), ['api', 'project']);

  await f.set([issue(1, 'on hold'), { ...two, updatedAt: '2024-01-02T00:00:00Z' }]);
  const changed = output(f.batch());
  assert.equal(changed.board.next, null);
  assert.equal(changed.issues['1'].next, null);
  assert.equal(changed.issues['2'].next, null);
  assert.deepEqual(changed.board.skipped, [
    { id: '1', reason: 'on hold' },
    { id: '2', reason: 'criterion review required' },
  ]);
  assert.deepEqual(await f.reads(), ['api', 'api', 'project', 'project']);
  inventories[2].revision = '2024-01-02T00:00:00Z';
  await f.inventory(inventories);
  assert.equal(output(f.batch()).board.next.id, '2');
  await assert.rejects(f.state(), { code: 'ENOENT' });
});

test('batch never emits cached or partial comparisons after source failure', async (t) => {
  const f = await fixture(t);
  await f.set([issue(2)]);
  const saved = output(f.scan());
  assert.equal(output(f.batch()).board.next.id, '2');
  // Board read succeeds, but the issue page is not safe to select from.
  await f.set([{ ...issue(2), labels: { totalCount: 1, nodes: [] } }]);
  const incomplete = f.batch();
  assert.equal(incomplete.status, 1);
  assert.match(incomplete.stderr, /incomplete dependencies or labels/i);
  assert.equal(incomplete.stdout, '');
  await f.set(null);
  const outage = f.batch();
  assert.equal(outage.status, 1);
  assert.match(outage.stderr, /HTTP 503/);
  assert.equal(outage.stdout, '');
  assert.deepEqual(JSON.parse(await f.state()), saved);
});

test('CLI refuses a whole-snapshot acknowledgment for missing or stale criterion proof', async (t) => {
  const f = await fixture(t);
  const row = issue(2);
  const criteria = [
    { id: 'render', state: 'done', evidence: 'artifact#render' },
    { id: 'publish', state: 'open' },
  ];
  const record = {
    url: row.url,
    revision: row.updatedAt,
    complete: true,
    criteria,
  };
  await f.set([row]);
  await f.inventory({ 2: record });
  assert.deepEqual(output(f.preview()).next.work, ['publish']);
  for (const inventories of [{}, { 2: { ...record, revision: 'older' } }]) {
    await f.inventory(inventories);
    const pending = output(f.scan());
    assert.equal(pending.next, null);
    assert.deepEqual(pending.unresolved, ['2']);
    assert.match(f.resolve(pending.token).stderr, /unaccounted/i);
  }
  criteria[1] = { id: 'publish', state: 'done', evidence: 'artifact#release' };
  await f.inventory({ 2: record });
  const accounted = output(f.scan());
  assert.deepEqual(accounted.unresolved, []);
  assert.equal(output(f.resolve(accounted.token)).status, 'resolved');
});

test('CLI persists skipped review even with no next ticket, without suppressing independent work', async (t) => {
  const f = await fixture(t);
  await f.set([issue(1, 'on hold')]);
  const held = output(f.scan());
  assert.equal(held.next, null);
  assert.equal(held.status, 'pending');
  assert.deepEqual(held.skipped, [{ id: '1', reason: 'on hold' }]);
  assert.deepEqual(held.scope, { source: 'github.com', repo, board: '3' });
  const saved = await f.state();
  assert.deepEqual(output(f.scan()), held);
  assert.equal(await f.state(), saved);
  await f.set([issue(1, 'on hold'), issue(2)]);
  const mixed = output(f.scan());
  assert.equal(mixed.next.id, '2');
  assert.deepEqual(mixed.remaining, ['2']);
  assert.equal(mixed.status, 'pending');
  assert.notEqual(mixed.token, held.token);
  assert.match(f.resolve(held.token).stderr, /stale/i);
  const resolved = output(f.resolve(mixed.token));
  assert.equal(resolved.status, 'resolved');
  assert.deepEqual(output(f.resolve(mixed.token)), resolved);
  assert.deepEqual(output(f.scan()), resolved);
  // Same selection and skip reason, but different picker input.
  await f.set([issue(1, 'on hold', 'decoration'), issue(2)]);
  const stale = f.resolve(mixed.token);
  assert.notEqual(stale.status, 0);
  assert.match(stale.stderr, /stale/i);
  const reopened = output(f.scan());
  assert.equal(reopened.status, 'pending');
  assert.notEqual(reopened.token, mixed.token);
  for (const scope of [[repo, '4'], [repo], ['example/pinwheels', '3']]) {
    const other = f.scan(...scope);
    assert.notEqual(other.status, 0);
    assert.match(other.stderr, /scope/i);
  }
  assert.deepEqual(output(f.scan()), reopened);
});

test('CLI preserves state on failed reads, distinguishes genuine empty, and rejects old tokens after a round trip', async (t) => {
  const f = await fixture(t);
  await f.set([]);
  const empty = output(f.scan());
  assert.equal(empty.status, 'clear');
  assert.equal(empty.next, null);
  assert.deepEqual(empty.skipped, []);
  await f.set([issue(1, 'needs review')]);
  const held = output(f.scan());
  assert.equal(held.status, 'pending');
  const saved = await f.state();
  await f.set(null);
  for (const failed of [f.scan(), f.resolve(held.token)]) {
    assert.notEqual(failed.status, 0);
    assert.match(failed.stderr, /HTTP 503/);
    assert.equal(failed.stdout, '');
  }
  assert.equal(await f.state(), saved);
  // A fresh empty read carries the pending review forward. Returning to the
  // original rows later does not bring the old acknowledgment token back.
  await f.set([]);
  const changed = output(f.scan());
  assert.equal(changed.status, 'pending');
  assert.deepEqual(changed.skipped, []);
  await f.set([issue(1, 'needs review')]);
  assert.match(f.resolve(held.token).stderr, /stale/i);
  const fresh = output(f.scan());
  assert.notEqual(fresh.token, held.token);
  assert.equal(output(f.resolve(fresh.token)).status, 'resolved');
});

test('preview and empty open keep their existing output and do not write review state', async (t) => {
  const f = await fixture(t);
  await f.set([issue(1, 'on hold')]);
  const expected = {
    next: null,
    remaining: [],
    unresolved: [],
    revisions: { 1: issue(1).updatedAt },
    skipped: [{ id: '1', reason: 'on hold' }],
  };
  // Empty open uses the same JSON path as preview without launching Pi.
  assert.deepEqual(output(f.preview()), expected);
  assert.deepEqual(output(f.open()), expected);
  await assert.rejects(f.state(), { code: 'ENOENT' });
});
