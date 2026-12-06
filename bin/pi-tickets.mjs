#!/usr/bin/env node
import { choose, gh, pick, readInventories, source } from '../src/picker.mjs';
import { assessProgress } from '../src/progress.mjs';
import { readFile } from 'node:fs/promises';
import { review } from '../src/review.mjs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const [mode, repo, board, ...extra] = process.argv.slice(2);
const usage = `Usage: pi-tickets preview|open OWNER/REPO [BOARD]
       pi-tickets progress OWNER/REPO EVIDENCE.json [STALE_MINUTES]
       pi-tickets review batch OWNER/REPO BOARD ISSUE [ISSUE ...]
       pi-tickets review scan STATE OWNER/REPO [BOARD]
       pi-tickets review resolve STATE OWNER/REPO [BOARD] TOKEN`;
/**
 * Check the CLI spelling of a source before invoking gh.
 * @param {string | undefined} repo OWNER/REPO from argv.
 * @param {string | undefined} board Optional positive decimal project number.
 * @returns {boolean | '' | undefined} Truthy only for a usable source.
 */
const validScope = (repo, board) =>
  repo &&
  /^[a-z\d][a-z\d-]*\/(?!\.{1,2}$)[\w.-]+$/i.test(repo) &&
  (board === undefined || /^[1-9]\d*$/.test(board));
/** @returns {never} Exit with a usage error, distinct from a failed source read. */
function badUsage() {
  console.error(usage);
  process.exit(2);
}
if (mode === '--help') {
  console.log(usage);
  process.exit(0);
}
try {
  if (mode === 'progress') {
    const [target, file, minutes = '300', ...rest] = process.argv.slice(3);
    if (
      !validScope(target, undefined) ||
      !file ||
      rest.length ||
      !/^[1-9]\d*$/.test(minutes) ||
      !Number.isSafeInteger(Number(minutes))
    )
      badUsage();
    const evidence = JSON.parse(await readFile(file, 'utf8'));
    const result = assessProgress(target, evidence, Date.now(), Number(minutes));
    console.log(JSON.stringify(result, null, 2));
  } else if (mode === 'review' && repo === 'batch') {
    const [target, project, ...ids] = process.argv.slice(4);
    if (
      !project || !validScope(target, project) || !ids.length ||
      ids.some((id) => !/^[1-9]\d*$/.test(id))
    ) badUsage();
    const rows = await source({ cwd: process.cwd(), queue: { repo: target, board: project } },
      (args) => gh(args, { host: 'github.com' }));
    const inventories = await readInventories();
    // Compare the board-wide pick with narrower what-if scopes, not admissions.
    const result = {
      board: choose(rows, { inventories }),
      issues: Object.fromEntries([...new Set(ids)].map((id) =>
        [id, choose(rows, { allowed: [id], inventories })])),
    };
    console.log(JSON.stringify(result, null, 2));
  } else if (mode === 'review') {
    const [action, file, target, ...args] = process.argv.slice(3);
    if (
      !['scan', 'resolve'].includes(action) ||
      !file ||
      (action === 'resolve' && !args.length)
    )
      badUsage();
    // Resolve takes the token last, whether or not a board was supplied.
    const resolveToken = action === 'resolve' ? args.pop() : undefined;
    if (args.length > 1 || !validScope(target, args[0]) || resolveToken === '')
      badUsage();
    const result = await review({
      file,
      cwd: process.cwd(),
      repo: target,
      board: args[0],
      resolveToken,
    });
    console.log(JSON.stringify(result, null, 2));
  } else {
    if (
      !['preview', 'open'].includes(mode) ||
      !validScope(repo, board) ||
      extra.length
    )
      badUsage();
    const result = await pick({ cwd: process.cwd(), queue: { repo, board } });
    if (mode === 'preview' || !result.next) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      if (!process.stdin.isTTY || !process.stdout.isTTY)
        throw Error(
          'open requires an interactive terminal; use preview for scripts',
        );
      console.error(
        'Selected: ' +
          result.next.url +
          '\nIn Pi: /ticket-work ' +
          repo +
          ' ' +
          result.next.id +
          (board ? ' ' + board : ''),
      );
      // Opening Pi is only a handoff. The user still has to enter the command
      // above; never pass issue contents or a model prompt as process input.
      const extension = fileURLToPath(
        new URL('../extensions/tickets.ts', import.meta.url),
      );
      const child = spawnSync('pi', ['-e', extension], { stdio: 'inherit' });
      if (child.error) throw child.error;
      process.exitCode = child.status ?? 1;
    }
  }
} catch (error) {
  console.error(/** @type {Error} */ (error).message);
  process.exitCode = 1;
}
