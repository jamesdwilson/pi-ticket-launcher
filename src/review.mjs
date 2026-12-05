import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { choose, gh, source } from './picker.mjs';

async function load(file, scope) {
  let text;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  const invalid = () => Error('Invalid review state');
  let state;
  try { state = JSON.parse(text); } catch { throw invalid(); }
  if (state?.version !== 1 || !state.scope || !['pending', 'clear', 'resolved'].includes(state.status) ||
      !/^[a-f0-9]{64}$/.test(state.snapshot) || typeof state.token !== 'string' || !state.token) throw invalid();
  if (Object.keys(scope).some(key => state.scope[key] !== scope[key])) {
    throw Error('Review state scope mismatch; use a separate state file');
  }
  return state;
}

async function save(file, record) {
  const temp = await mkdtemp(join(dirname(file), '.ticket-review-'));
  try {
    const staged = join(temp, 'state.json');
    await writeFile(staged, JSON.stringify(record, null, 2) + '\n', {mode: 0o600});
    await rename(staged, file);
  } finally {
    await rm(temp, {recursive: true, force: true});
  }
}

// Single writer; both operations require a successful fresh read before changing state.
export async function review({file, cwd, repo, board, resolveToken}) {
  const host = 'github.com';
  const scope = {source: host, repo, board: board ?? null};
  const prior = await load(file, scope);
  const rows = await source({cwd, queue: {repo, board}}, args => gh(args, {host}));
  rows.sort((a, b) => a.id.localeCompare(b.id));
  const choice = choose(rows);
  const snapshot = createHash('sha256').update(JSON.stringify({scope, rows, choice})).digest('hex');
  const changed = prior?.snapshot !== snapshot;
  const record = {
    version: 1, scope, snapshot,
    token: changed ? randomUUID() : prior.token,
    // A pending review survives even if the tickets that triggered it disappear.
    status: changed ? (choice.skipped.length || prior?.status === 'pending' ? 'pending' : 'clear') : prior.status,
    ...choice,
  };
  if (changed) await save(file, record);
  if (resolveToken !== undefined) {
    if (changed || resolveToken !== record.token) throw Error('Stale review token; scan again');
    if (record.status === 'clear') throw Error('No pending review to resolve');
    if (record.status === 'pending') {
      record.status = 'resolved';
      await save(file, record);
    }
  }
  return record;
}
