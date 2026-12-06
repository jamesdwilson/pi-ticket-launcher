import assert from 'node:assert/strict';
import { test } from 'bun:test';
import { rank as choose } from './picker.mjs';

// Give every card the same ready status so only the reviewed policy can exclude it.
const rows = ['lantern', 'ribbon', 'kite', 'balloon'].map((id, rank) => ({
  id,
  rank,
  url: `https://tickets.invalid/${id}`,
  status: 'ready',
  board: true,
  labels: [],
  blockers: [],
}));
/** @type {import('./picker.mjs').SelectionPolicy & {held: Record<string, string>}} */
const scope = {
  allowed: ['lantern', 'ribbon', 'kite'],
  held: {
    lantern: 'Needs a fixture from the illustrator',
    ribbon: 'Material approval required for this ticket',
  },
};
test('a ready card does not cancel a written hold; examine the remaining permitted slices', () => {
  const choice = choose(rows, scope);
  assert.equal(choice.next.id, 'kite');
  assert.deepEqual(choice.remaining, ['kite']);
  assert.deepEqual(
    choice.skipped.map((x) => x.id),
    ['lantern', 'ribbon', 'balloon'],
  );
});
test('no fallback outside the reviewed set when the last permitted slice is consumed', () => {
  // Once kite is visited, balloon still can't be promoted from outside the reviewed set.
  const choice = choose(rows, { ...scope, visited: ['kite'] });
  assert.equal(choice.next, null);
  assert.deepEqual(choice.remaining, []);
  assert.deepEqual(
    choice.skipped.map((x) => x.reason),
    [
      scope.held.lantern,
      scope.held.ribbon,
      'already handled in this admission',
      'outside admitted scope',
    ],
  );
});
