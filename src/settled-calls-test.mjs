import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { settledCalls } from './settled-calls.mjs';

/**
 * Build fresh arrays for a single call and its recorded error. Keep isError
 * optional in the fixture type because one negative case deletes it on purpose.
 * @returns {[import('./settled-calls.mjs').TranscriptCall[], import('./settled-calls.mjs').TranscriptTask[], (Omit<import('./settled-calls.mjs').TranscriptResult, 'isError'> & {isError?: boolean})[]]}
 */
const slice = () => [
  [{ entry: 5, generation: 4, name: 'paint_moon', callId: 'pearl' }],
  [
    {
      id: 6,
      owner: 4,
      assistant: 5,
      callId: 'pearl',
      result: 7,
    },
  ],
  [{ task: 6, entry: 7, name: 'paint_moon', callId: 'pearl', isError: true }],
];
test('one recorded failure still counts as a result, never as permission to retry', () =>
  assert.deepEqual(settledCalls(...slice()), [
    {
      assistant: 5,
      task: 6,
      result: 7,
      name: 'paint_moon',
      isError: true,
    },
  ]));
test('parallel calls from one answer join by identity, not array position', () => {
  const [calls, tasks, results] = slice();
  calls.push({ ...calls[0], callId: 'marble' });
  tasks.push({ ...tasks[0], id: 8, result: 9, callId: 'marble' });
  results.push({
    ...results[0],
    entry: 9,
    task: 8,
    callId: 'marble',
    isError: false,
  });
  // Task array order is deliberately different from result order.
  assert.deepEqual(
    settledCalls(calls, tasks.reverse(), results).map((x) => [
      x.task,
      x.isError,
    ]),
    [
      [6, true],
      [8, false],
    ],
  );
});
/** @type {Record<string, (slice: ReturnType<typeof slice>) => unknown>} */
const corruptions = {
  missing: (x) => x[2].pop(),
  duplicate: (x) => x[1].push(x[1][0]),
  foreign: (x) => x[1][0].owner++,
  renamed: (x) => (x[2][0].name = 'redraw'),
  outOfOrder: (x) => x[0][0].entry++,
  unknown: (x) => delete x[2][0].isError,
};

// Break one link at a time so a complete-looking but ambiguous slice can't pass.
for (const [label, change] of Object.entries(corruptions)) {
  test(label, () => {
    const x = slice();
    change(x);
    assert.throws(() => settledCalls(...x), /unfinished/);
  });
}
