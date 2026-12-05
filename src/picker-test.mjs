import assert from 'node:assert/strict';
import { rank as choose, source } from './picker.mjs';
import { decision } from './queue-run.mjs';

/**
 * Start with an eligible board row; override only the signal the scenario needs.
 * @param {string} id Numeric fixture ID used as a rank as well.
 * @param {Partial<import('./picker.mjs').TicketRow>} [more] Row overrides.
 * @returns {import('./picker.mjs').TicketRow}
 */
const r = (id, more = {}) => ({
  id,
  url: 'https://example.org/' + id,
  rank: +id,
  labels: [],
  blockers: [],
  status: 'todo',
  board: true,
  ...more,
});
const rows = [
  r('1', { priority: 'P0' }),
  r('2', { priority: 'P0', blockers: ['1'] }),
  r('3', { priority: 'P1', sequence: 2 }),
  r('4', { priority: 'P1', sequence: 1 }),
  r('5', { status: 'blocked' }),
  r('6', { unboarded: true }),
  r('7', { labels: ['needs-review'] }),
];
const p = {
  queueScope: { allowed: 'project', held: { 1: 'requires review' }, limit: 2 },
};
// The admissions here use in-memory rows; the final assertion covers a failing transport.
/** @type {import('./picker.mjs').TicketReader} */
const reader = (_, opts) => choose(rows, opts);
// The held P0 is unavailable; sequence breaks the P1 tie before the cap stops selection.
assert.equal((await decision({}, p, [], reader)).next.id, '4');
assert.equal((await decision({}, p, ['4'], reader)).next.id, '3');
assert.equal((await decision({}, p, ['4', '3'], reader)).next, null);
assert.deepEqual(choose(rows, { allowed: [] }).remaining, []);
// Reverse input order to verify that ranking, not fixture arrival order, wins.
assert.deepEqual(
  choose(rows.reverse(), { held: p.queueScope.held }).remaining,
  ['4', '3'],
);
await assert.rejects(
  source({ queue: { repo: 'o/r' } }, async () => ({ errors: ['unavailable'] })),
);
console.log(
  'PASS: priority, sequence, held, dependent, board and label exclusions, stable order, scoped allow-list, consumed tickets, finite cap and unreadable source.',
);
