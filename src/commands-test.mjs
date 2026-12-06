import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { choose } from './picker.mjs';
import { registerTickets } from './commands.mjs';

/**
 * Stand in for the Pi command surface. Captured notices, prompts, reads, and
 * messages let each test distinguish a preview from an actual work submission.
 * Never start Pi or use a real source here.
 */
function harness() {
  const commands = {},
    sent = [],
    notices = [],
    prompts = [],
    reads = [];
  /** @type {import('./picker.mjs').TicketRow[]} */
  const rows = ['1', '2'].map((id) => ({
    id,
    rank: +id,
    revision: 'fixture',
    blockers: [],
    url: `https://github.com/o/r/issues/${id}`,
  }));
  registerTickets(
    {
      registerCommand: (name, cmd) => {
        commands[name] = cmd.handler;
      },
      sendUserMessage: (msg) => sent.push(msg),
    },
    // Use the real selector so a work request must pass the same scope checks.
    (config, policy) => {
      reads.push(config.queue);
      const inventories = Object.fromEntries(
        rows.map((r) => [
          r.id,
          {
            url: r.url,
            revision: 'fixture',
            complete: true,
            criteria: [
              { id: 'finished sample', state: 'done', evidence: 'review#1' },
              { id: 'remaining sample', state: 'open' },
            ],
          },
        ]),
      );
      return choose(rows, { ...policy, inventories });
    },
  );
  const ctx = {
    mode: 'tui',
    hasUI: true,
    isIdle: () => true,
    ui: {
      confirm: (_, url) => {
        prompts.push(url);
        return true;
      },
      notify: (msg) => notices.push(msg),
    },
  };
  return { commands, ctx, sent, notices, prompts, reads, rows };
}

test('preview sends nothing; work selects the exact lower-ranked issue on the specified board', async () => {
  const h = harness();
  await h.commands['ticket-next']('o/r 3', h.ctx);
  assert.deepEqual(h.notices, [h.rows[0].url]);
  assert.deepEqual(h.sent, []);
  await h.commands['ticket-work']('o/r 2 3', h.ctx);
  assert.deepEqual(h.reads, Array(2).fill({ repo: 'o/r', board: '3' }));
  assert.deepEqual(h.prompts, [h.rows[1].url]);
  assert.deepEqual(h.sent, [
    `Work only on ${h.rows[1].url} in this session. Remaining criteria only: ["remaining sample"]. Preserve all holds. Do not start another issue.`,
  ]);
});

test('cancel and RPC mode never submit', async () => {
  const h = harness();
  // Try both a declined UI confirmation and a mode that may not request one.
  h.ctx.ui.confirm = () => false;
  await h.commands['ticket-work']('o/r 2', h.ctx);
  h.ctx.mode = 'rpc';
  await assert.rejects(
    h.commands['ticket-work']('o/r 2', h.ctx),
    /interactive/,
  );
  assert.deepEqual(h.sent, []);
});

test('hold added after preview prevents work, without fallback', async () => {
  const h = harness();
  await h.commands['ticket-next']('o/r', h.ctx);
  // Keep a second eligible row around: it must not be substituted for issue 1.
  h.rows[0].labels = ['blocked'];
  await assert.rejects(
    h.commands['ticket-work']('o/r 1', h.ctx),
    /not eligible/,
  );
  assert.deepEqual(h.sent, []);
});
