import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { choose, gh, source, readInventories } from './picker.mjs';

/**
 * @typedef {object} ReviewScope Identity of the source a state file belongs to.
 * @property {string} source GitHub hostname.
 * @property {string} repo OWNER/REPO as supplied by the caller.
 * @property {string | number | null} board Board ID, or null for a repo-only scan.
 */

/**
 * @typedef {object} ReviewMarker Persisted fields reused across scans.
 * @property {1} version On-disk format version.
 * @property {ReviewScope} scope Prevents accidental reuse for another source.
 * @property {string} snapshot Hash of the scope, normalized rows, and selection.
 * @property {string} token Acknowledgment token for this particular observation.
 * @property {'pending' | 'clear' | 'resolved'} status Review state, not permission to work.
 */

/** @typedef {ReviewMarker & import('./picker.mjs').Selection} ReviewRecord */

/**
 * @typedef {object} ReviewOptions Inputs shared by scan and resolve.
 * @property {string} file State path; its parent directory must already exist.
 * @property {string} cwd Caller working directory.
 * @property {string} repo GitHub repository in OWNER/REPO form.
 * @property {string | number} [board] Optional project board.
 * @property {string} [resolveToken] Token from a prior scan; omit to scan only.
 */

/**
 * Read just the old marker: the selection itself is always rebuilt from GitHub.
 * @param {string} file State path.
 * @param {ReviewScope} scope Expected source identity.
 * @returns {Promise<ReviewMarker | null>} Null for an absent file, not an invalid one.
 */
async function load(file, scope) {
  let text;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT')
      return null;
    throw error;
  }
  const invalid = () => Error('Invalid review state');
  /** @type {ReviewMarker} */
  let state;
  try {
    state = JSON.parse(text);
  } catch {
    throw invalid();
  }
  if (
    state?.version !== 1 ||
    !state.scope ||
    !['pending', 'clear', 'resolved'].includes(state.status) ||
    !/^[a-f0-9]{64}$/.test(state.snapshot) ||
    typeof state.token !== 'string' ||
    !state.token
  )
    throw invalid();
  if (
    /** @type {(keyof ReviewScope)[]} */ (Object.keys(scope)).some(
      (key) => state.scope[key] !== scope[key],
    )
  ) {
    throw Error('Review state scope mismatch; use a separate state file');
  }
  return state;
}

/**
 * Stage beside the destination so rename can replace it without exposing partial JSON.
 * This protects readers from a partial write; it does not serialize multiple writers.
 * @param {string} file State path.
 * @param {ReviewRecord} record Complete replacement record.
 * @returns {Promise<void>}
 */
async function save(file, record) {
  const temp = await mkdtemp(join(dirname(file), '.ticket-review-'));
  try {
    const staged = join(temp, 'state.json');
    await writeFile(staged, JSON.stringify(record, null, 2) + '\n', {
      mode: 0o600,
    });
    await rename(staged, file);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

/**
 * Scan or acknowledge a review. The caller owns a single-writer state file;
 * neither operation can update it without a fresh, complete read.
 * @param {ReviewOptions} options Source and state file, plus a token for resolve.
 * @returns {Promise<ReviewRecord>}
 */
export async function review({ file, cwd, repo, board, resolveToken }) {
  // A saved scope must not silently follow a different GH_HOST on the next invocation.
  const host = 'github.com';
  const scope = { source: host, repo, board: board ?? null };
  const prior = await load(file, scope);
  const rows = await source({ cwd, queue: { repo, board } }, (args) =>
    gh(args, { host }),
  );
  // Canonicalize row order before hashing; hash inputs as well as the visible decision.
  rows.sort((a, b) => a.id.localeCompare(b.id));
  const inventories = await readInventories();
  const choice = choose(rows, { inventories });
  const snapshot = createHash('sha256')
    .update(JSON.stringify({ scope, rows, choice, inventories }))
    .digest('hex');
  const changed = prior?.snapshot !== snapshot;
  /** @type {ReviewRecord} */
  const record = {
    version: 1,
    scope,
    snapshot,
    token: changed ? randomUUID() : prior.token,
    // A pending review survives even if the tickets that triggered it disappear.
    status: changed
      ? choice.skipped.length || prior?.status === 'pending'
        ? 'pending'
        : 'clear'
      : prior.status,
    ...choice,
  };
  // Save new observations even on resolve, then reject the now-stale token.
  if (changed) await save(file, record);
  if (resolveToken !== undefined) {
    if (changed || resolveToken !== record.token)
      throw Error('Stale review token; scan again');
    if (choice.unresolved?.some((id) => !choice.remaining.includes(id)))
      throw Error('Unaccounted skipped criteria; current review required');
    if (record.status === 'clear') throw Error('No pending review to resolve');
    if (record.status === 'pending') {
      record.status = 'resolved';
      await save(file, record);
    }
  }
  return record;
}
