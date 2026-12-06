import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { choose } from './picker.mjs';
import { instruction } from './queue-run.mjs';

test('only the remaining requirement reaches the assignment', () => {
  const row = {
    id: '1',
    url: 'https://example.invalid/1',
    revision: 'v1',
    rank: 0,
    blockers: [],
  };
  const criteria = [
    { id: 'first sample', state: 'done', evidence: 'receipt#1' },
    { id: 'second sample', state: 'open' },
  ];
  const policy = {
    inventories: {
      1: { url: row.url, revision: 'v1', complete: true, criteria },
    },
  };
  const select = () => choose([row], policy);
  assert.deepEqual(select().next?.work, ['second sample']);
  assert.throws(() => instruction(row), /criteria required/);
  assert.match(instruction(select().next), /second sample/);
  criteria[1] = { id: 'second sample', state: 'done', evidence: 'receipt#2' };
  assert.equal(select().next, null);
  assert.deepEqual(select().unresolved, []);
  criteria[1].evidence = 'receipt#1';
  assert.deepEqual(select().unresolved, ['1']);
  delete criteria[1].evidence;
  assert.deepEqual(select().unresolved, ['1']);
  criteria[1] = {
    id: 'second sample',
    state: 'blocked',
    blocker: 'awaiting licensed sample',
  };
  assert.deepEqual(select().unresolved, []);
  row.revision = 'v2';
  assert.deepEqual(select().unresolved, ['1']);
  assert.equal(select().next, null);
});
