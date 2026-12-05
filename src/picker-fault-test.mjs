import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { source, rank as choose } from './picker.mjs';
import { decision } from './queue-run.mjs';

// These readers don't use the filesystem or real gh. Keep the admission fixtures
// minimal so each scenario changes only the part of the read or gate it exercises.
const c = { queue: { repo: 'owner/repo', board: 1 } },
  p = { queueScope: { allowed: 'project', held: {}, limit: 4 } };
/** @param {number} i Issue number in the fixture repository. */
const link = (i) => 'https://github.com/owner/repo/issues/' + i;
/** @param {number} number Open issue with a complete, empty label and blocker list. */
const issue = (number) => ({
  number,
  url: link(number),
  labels: { totalCount: 0, nodes: [] },
  blockedBy: { totalCount: 0, nodes: [] },
});
/** @param {number} number Issue represented by a Todo card on the test board. */
const card = (number) => ({
  content: { type: 'Issue', repository: 'owner/repo', number },
  status: 'Todo',
});
/**
 * Allow deliberately incomplete payloads so the tests can exercise wire validation.
 * @param {object[]} nodes Issue nodes, possibly malformed.
 * @param {number} [totalCount] Declared count for the whole issue set, not this page.
 * @param {{hasNextPage?: boolean, endCursor?: string | null}} [pageInfo] Pagination fields.
 */
const page = (
  nodes,
  totalCount = nodes.length,
  pageInfo = { hasNextPage: false, endCursor: null },
) => ({ data: { repository: { issues: { nodes, totalCount, pageInfo } } } });
/**
 * @param {object[]} items Cards, including ones that cannot be read.
 * @param {number} [totalCount] Declared count; override to simulate truncation.
 */
const board = (items, totalCount = items.length) => ({ items, totalCount });
/**
 * Route the board call separately and serve issue pages in request order.
 * @param {ReturnType<typeof board>} b Board response.
 * @param {...object} pages GraphQL payloads, including deliberate faults.
 * @returns {import('./picker.mjs').GitHubReader}
 */
const api =
  (b, ...pages) =>
  async (args) =>
    args[0] === 'project' ? b : pages.shift();
// Incomplete input must reject the whole read, not masquerade as an empty queue.
/** @type {[string, ReturnType<typeof board>, object[]][]} */
const badReads = [
  ['missing page direction', board([]), [page([issue(1)], 1, {})]],
  ['duplicate card', board([card(1), card(1)]), [page([issue(1)])]],
  ['truncated board', board([], 1), [page([])]],
  ['redacted board', board([{ content: { type: 'Redacted' } }]), [page([])]],
  [
    'issue points to other repository',
    board([card(1)]),
    [page([{ ...issue(1), url: 'https://github.com/other/repo/issues/1' }])],
  ],
  [
    'missing label name',
    board([]),
    [page([{ ...issue(1), labels: { totalCount: 1, nodes: [{}] } }])],
  ],
  [
    'truncated dependency set',
    board([]),
    [page([{ ...issue(1), blockedBy: { totalCount: 2, nodes: [] } }])],
  ],
  [
    'partial GraphQL error',
    board([]),
    [{ ...page([]), errors: [{ message: 'partial' }] }],
  ],
  [
    'repeated cursor',
    board([]),
    [
      page([], 2, { hasNextPage: true, endCursor: 'x' }),
      page([], 2, { hasNextPage: true, endCursor: 'x' }),
    ],
  ],
  [
    'duplicate issue across pages',
    board([]),
    [
      page([issue(1)], 2, { hasNextPage: true, endCursor: 'x' }),
      page([issue(1)], 2),
    ],
  ],
];
for (const [name, b, pages] of badReads)
  test(name, () => assert.rejects(source(c, api(b, ...pages))));
test('pagination, membership and cross-repo open versus closed dependency', async () => {
  // Both dependencies belong to a different repo; state, not membership, decides.
  /** @param {'OPEN' | 'CLOSED'} state Dependency state in the response. */
  const dep = (state) => ({
    totalCount: 1,
    nodes: [{ state, url: 'https://github.com/other/repo/issues/9' }],
  });
  const r = await source(
    c,
    api(
      board([card(1), card(2)]),
      page([{ ...issue(1), blockedBy: dep('OPEN') }], 3, {
        hasNextPage: true,
        endCursor: 'x',
      }),
      page([{ ...issue(2), blockedBy: dep('CLOSED') }, issue(3)], 3),
    ),
  );
  assert.deepEqual(choose(r).remaining, ['2']);
});
for (const label of ['status:in-review', 'on-hold', 'awaiting-review'])
  test(label + ' is held', () =>
    assert.equal(
      choose([{ id: '1', labels: [label], blockers: [] }]).next,
      null,
    ),
  );
test('local ticket source ignores directory and symlink lookalikes', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'pi-source-'));
  try {
    await fs.mkdir(root + '/tickets');
    await fs.mkdir(root + '/tickets/Folder.md');
    await fs.writeFile(root + '/tickets/Real.md', '');
    await fs.symlink('../tickets/Real.md', root + '/tickets/Link.md');
    assert.deepEqual(
      (await source({ cwd: root, queue: { local: 'tickets' } })).map(
        (x) => x.id,
      ),
      ['Real.md'],
    );
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
test('transient read recovers before selection', async () => {
  // Stub out the wait so this checks retry count without sleeping in real time.
  let calls = 0;
  const res = await decision(
    c,
    p,
    [],
    async () => {
      if (++calls < 3) throw Error('HTTP 503: service unavailable');
      return { next: { id: '2' } };
    },
    { sleep: async () => {} },
  );
  assert.equal(res.next.id, '2');
  assert.equal(calls, 3);
});
for (const [name, msg, expected] of [
  ['outage bounded', 'HTTP 502', 3],
  ['forbidden', 'HTTP 403', 1],
  ['invalid board', 'Incomplete project board', 1],
])
  test(name, async () => {
    let calls = 0;
    await assert.rejects(
      decision(
        c,
        p,
        [],
        async () => {
          calls++;
          throw Error(msg);
        },
        { sleep: async () => {} },
      ),
    );
    assert.equal(calls, expected);
  });
test('stop during retry wait', async () => {
  let calls = 0,
    stop = false;
  await assert.rejects(
    decision(
      c,
      p,
      [],
      async () => {
        calls++;
        throw Error('HTTP 503');
      },
      {
        sleep: async () => {
          stop = true;
        },
        stopped: () => stop,
      },
    ),
    /stop/i,
  );
  assert.equal(calls, 1);
});
test('deadline passing during a successful read prevents dispatch', async () => {
  let t = 1;
  await assert.rejects(
    decision(
      c,
      { ...p, deadline: 5 },
      [],
      async () => {
        t = 6;
        return { next: { id: '1' } };
      },
      { now: () => t },
    ),
    /deadline/i,
  );
});
import { verifyQueueResume } from './queue-run.mjs';
const saved = {
    queueRequest: 'request',
    queueCurrent: { id: '1', url: link(1) },
    queueVisited: ['1'],
  },
  adm = { ...p, requestId: 'request' };
/**
 * @param {import('./picker.mjs').TicketRow[]} rows Current queue contents after restart.
 * @returns {import('./picker.mjs').TicketReader}
 */
const reader = (rows) => (_, opts) => choose(rows, opts);
/** @param {number} i Fixture issue number and rank. */
const row = (i) => ({
  id: String(i),
  rank: i,
  url: link(i),
  labels: [],
  blockers: [],
});
test('resume unfinished last ticket at ticket limit', () =>
  verifyQueueResume(
    c,
    { ...adm, queueScope: { ...adm.queueScope, limit: 1 } },
    saved,
    reader([row(1)]),
  ));
test('saved ticket gained a hold during stop', () =>
  assert.rejects(
    verifyQueueResume(
      c,
      adm,
      saved,
      reader([{ ...row(1), labels: ['on-hold'] }, row(2)]),
    ),
    /no longer eligible/,
  ));
test('saved ticket vanished during stop', () =>
  assert.rejects(
    verifyQueueResume(c, adm, saved, reader([row(2)])),
    /no longer eligible/,
  ));
test('changed resume identity', () =>
  assert.rejects(
    verifyQueueResume(
      c,
      adm,
      { ...saved, queueRequest: 'other' },
      reader([row(1)]),
    ),
    /mismatch/,
  ));
test('blank hold reason cannot silently release a ticket', () =>
  assert.rejects(
    decision(
      c,
      { queueScope: { ...p.queueScope, held: { 1: '' } } },
      [],
      reader([row(1)]),
    ),
    /scope/,
  ));
