#!/usr/bin/env node
import { pick } from '../src/picker.mjs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const [mode, repo, board, ...extra] = process.argv.slice(2);
const usage = 'Usage: pi-tickets preview|open OWNER/REPO [BOARD]';
if (mode === '--help') { console.log(usage); process.exit(0); }
if (!['preview', 'open'].includes(mode) || !repo || !/^[a-z\d][a-z\d-]*\/(?!\.{1,2}$)[\w.-]+$/i.test(repo) ||
    extra.length || (board !== undefined && !/^[1-9]\d*$/.test(board))) {
  console.error(usage); process.exit(2);
}
try {
  const result = await pick({ cwd: process.cwd(), queue: {repo, board} });
  if (mode === 'preview' || !result.next) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    if (!process.stdin.isTTY || !process.stdout.isTTY) throw Error('open requires an interactive terminal; use preview for scripts');
    console.error('Selected: ' + result.next.url + '\nIn Pi: /ticket-work ' + repo + ' ' + result.next.id + (board ? ' ' + board : ''));
    // Never pass issue contents or a model prompt as process input.
    const extension = fileURLToPath(new URL('../extensions/tickets.ts', import.meta.url));
    const child = spawnSync('pi', ['-e', extension], {stdio:'inherit'});
    if (child.error) throw child.error;
    process.exitCode = child.status ?? 1;
  }
} catch (error) {
  console.error(error.message); process.exitCode = 1;
}
