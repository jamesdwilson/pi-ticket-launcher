import assert from 'node:assert/strict';
import test from 'node:test';
import { choose } from './picker.mjs';

const rows = ['lantern', 'ribbon', 'kite', 'balloon'].map((id, rank) => ({
  id,
  rank,
  url: `https://tickets.invalid/${id}`,
  status: 'ready',
  board: true,
  labels: [],
  blockers: [],
}));
const scope = {
  allowed: ['lantern', 'ribbon', 'kite'],
  held: {
    lantern: 'Needs a fixture from the illustrator',
    ribbon: 'Manual sample already accepted',
  },
};
test('a ready card does not cancel a written hold; examine the remaining permitted slices', () => {
  const choice = choose(rows, scope);
  assert.equal(choice.next.id, 'kite');
  assert.deepEqual(choice.remaining, ['kite']);
  assert.deepEqual(choice.skipped.map((x) => x.id), ['lantern', 'ribbon', 'balloon']);
});
test('no fallback outside the reviewed set when the last permitted slice is consumed', () => {
  const choice = choose(rows, { ...scope, visited: ['kite'] });
  assert.equal(choice.next, null);
  assert.deepEqual(choice.remaining, []);
  assert.deepEqual(choice.skipped.map((x) => x.reason), [
    scope.held.lantern,
    scope.held.ribbon,
    'already handled in this admission',
    'outside admitted scope',
  ]);
});
