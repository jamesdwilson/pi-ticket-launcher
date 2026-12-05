import { pick } from './picker.mjs';

/**
 * @typedef {object} ReviewedScope The selection limits supplied by a reviewed admission.
 * @property {readonly string[] | 'project'} allowed Specific ticket IDs or the entire project.
 * @property {Readonly<Record<string, string>>} held Written, nonblank hold reasons by ID.
 * @property {Record<string,import('./criteria.mjs').Inventory>} [inventories] Current criterion reviews by ID.
 * @property {number} limit Maximum distinct tickets to handle (1–100).
 */

/**
 * @typedef {object} Admission Caller-owned authorization context; this module only checks selection limits.
 * @property {ReviewedScope} queueScope Reviewed restrictions.
 * @property {number} deadline Cutoff in milliseconds on the same clock as `now`.
 * @property {string} requestId Identity that ties a resume checkpoint to this admission.
 */

/**
 * @typedef {object} QueueCheckpoint Saved position within an admission.
 * @property {string} queueRequest Admission identity from when the position was saved.
 * @property {import('./picker.mjs').TicketRef} queueCurrent Unfinished ticket to recheck.
 * @property {string[]} queueVisited IDs already counted, ending with the current ticket.
 */

/**
 * @typedef {object} DecisionControls Injectable timing and cancellation hooks.
 * @property {(ms: number) => Promise<void>} [sleep] Wait before retrying a transient read.
 * @property {() => number} [now] Clock in milliseconds; defaults to Date.now.
 * @property {() => boolean} [stopped] True after the caller asks the queue to stop.
 */

/**
 * Reject malformed limits and blank holds rather than silently broadening the scope.
 * @param {{queueScope?: ReviewedScope}} p Admission whose limits are being checked.
 * @returns {ReviewedScope} The existing scope, unchanged.
 */
export function validScope(p) {
  const q = p.queueScope;
  if (
    !q ||
    !(
      q.allowed === 'project' ||
      (Array.isArray(q.allowed) &&
        q.allowed.every((x) => typeof x === 'string'))
    ) ||
    !Number.isInteger(q.limit) ||
    q.limit < 1 ||
    q.limit > 100 ||
    !q.held ||
    typeof q.held !== 'object' ||
    Array.isArray(q.held) ||
    Object.values(q.held).some((v) => typeof v !== 'string' || !v.trim())
  )
    throw Error('Invalid reviewed queue scope');
  return q;
}

/**
 * Make one selection within the admission. Retry only recognized transient read
 * failures, at most twice. This function doesn't submit work.
 * @param {import('./picker.mjs').SourceConfig} c Source to read.
 * @param {Pick<Admission, 'queueScope' | 'deadline'>} p Reviewed limits and cutoff.
 * @param {readonly string[]} visited IDs already counted against the limit.
 * @param {import('./picker.mjs').TicketReader} [reader] Injectable source reader.
 * @param {DecisionControls} [controls] Clock, wait and stop hooks.
 * @returns {Promise<import('./picker.mjs').Selection | {next: null, reason: string}>}
 */
export async function decision(
  c,
  p,
  visited,
  reader = pick,
  {
    sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
    now = Date.now,
    stopped = () => false,
  } = {},
) {
  const q = validScope(p);
  if (visited.length >= q.limit)
    return { next: null, reason: 'ticket limit reached' };
  // Check again after every wait and successful read: either can outlive the admission.
  const gate = () => {
    if (stopped()) throw Error('Queue stop requested');
    if (now() >= p.deadline) throw Error('Queue deadline reached');
  };
  for (let attempt = 0; ; attempt++) {
    gate();
    let result;
    try {
      result = await reader(c, { ...q, visited });
    } catch (e) {
      // Repeat only the ticket-source read. Never repeat worker submission or tool effects.
      const msg =
        /** @type {Error & {stderr?: string}} */ (e).stderr ||
        /** @type {Error} */ (e).message ||
        '';
      if (
        attempt >= 2 ||
        !/(?:HTTP\s+(?:502|503|504)\b|ECONNRESET|ETIMEDOUT|EAI_AGAIN|TLS handshake timeout|connection reset by peer|Issue list changed; retry read)/i.test(
          msg,
        )
      )
        throw e;
      gate();
      const delay = 250 * 2 ** attempt;
      if (now() + delay >= p.deadline) throw Error('Queue deadline reached');
      await sleep(delay);
      continue;
    }
    gate();
    return result;
  }
}

/**
 * Render the handoff text for a single ticket. The caller supplies the admission separately.
 * @param {{url: string, work?: string[]}} x Selected ticket (only its URL is included).
 * @returns {string}
 */
export function instruction(x) {
  if (
    !Array.isArray(x.work) ||
    !x.work.length ||
    !x.work.every((id) => typeof id === 'string' && id.trim())
  )
    throw Error('Reviewed open criteria required for assignment');
  return (
    'Current ticket selected by the project queue: ' +
    x.url +
    '. Remaining criteria only: ' +
    JSON.stringify(x.work) +
    '. Work only within the admission below and all product holds. Read the latest handback before any write; if it is stale, held, already fulfilled or unauthorised, record the reason and mark this ticket blocked or done. Do not work other tickets yourself. Use work_loop ready only for unfinished work on this ticket; done or blocked advances the queue. A project-wide pause uses paused.'
  );
}

/**
 * Recheck the exact unfinished ticket against fresh data. Never select a
 * replacement during resume; the caller must reconcile a stale checkpoint.
 * @param {import('./picker.mjs').SourceConfig} c Source to read.
 * @param {Admission} p Admission being resumed.
 * @param {QueueCheckpoint} state Saved ticket and visited IDs.
 * @param {import('./picker.mjs').TicketReader} [reader] Injectable source reader.
 * @returns {Promise<void>} Resolves only when the checkpoint can still be used.
 */
export async function verifyQueueResume(c, p, state, reader = pick) {
  const q = validScope(p),
    id = state.queueCurrent?.id,
    visited = state.queueVisited;
  if (
    state.queueRequest !== p.requestId ||
    !id ||
    !Array.isArray(visited) ||
    visited.at(-1) !== id ||
    new Set(visited).size !== visited.length ||
    visited.length > q.limit
  )
    throw Error('Queue checkpoint mismatch');
  if (q.allowed !== 'project' && !q.allowed.includes(id))
    throw Error('Saved ticket outside admitted scope');
  // The unfinished ticket already occupies the last slot. Exclude it from the
  // count for this recheck so a full admission can still resume its last ticket.
  const d = await decision(
    c,
    { ...p, queueScope: { ...q, allowed: [id] } },
    visited.slice(0, -1),
    reader,
  );
  if (
    d.next?.id !== id ||
    d.next.url !== state.queueCurrent.url ||
    JSON.stringify(d.next.work) !== JSON.stringify(state.queueCurrent.work)
  )
    throw Error(
      'Saved ticket is no longer eligible; reconcile before resuming',
    );
}
