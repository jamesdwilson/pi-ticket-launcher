/** @typedef {{issue: number, at: string}} TicketAction */

/**
 * Assess the latest attested action, not the time the evidence was read.
 * @param {string} repo GitHub repository selected by the caller.
 * @param {unknown} evidence Parsed JSON supplied by the caller.
 * @param {number} observedMs Local clock at the check, in epoch milliseconds.
 * @param {number} staleMinutes Positive whole-minute threshold (inclusive).
 */
export function assessProgress(repo, evidence, observedMs, staleMinutes) {
  if (!Array.isArray(evidence)) throw Error('Expected an array of evidence');
  /** @type {TicketAction | null} */
  let latestAction = null;
  let latestMs = -Infinity;
  for (const row of evidence) {
    if (!row || typeof row.repo !== 'string')
      throw Error('Evidence record requires a repository');
    if (row.repo.toLowerCase() !== repo.toLowerCase()) continue;
    if (row.kind === 'check' || row.verified === false) continue;
    if (row.kind !== 'action' || row.verified !== true)
      throw Error('Expected an action with explicit verification');
    if (!Number.isSafeInteger(row.issue) || row.issue <= 0)
      throw Error('Action requires a positive issue number');
    if (
      typeof row.at !== 'string' ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(row.at)
    )
      throw Error('Expected a UTC action timestamp');
    const ms = Date.parse(row.at);
    // Round-trip to reject calendar overflows that Date.parse normalizes.
    const canonical = row.at.includes('.')
      ? row.at
      : row.at.replace('Z', '.000Z');
    if (!Number.isFinite(ms) || new Date(ms).toISOString() !== canonical)
      throw Error('Invalid action timestamp');
    if (ms > observedMs) throw Error('Action timestamp is in the future');
    if (ms > latestMs) {
      latestMs = ms;
      latestAction = { issue: row.issue, at: row.at };
    }
  }
  const ageMs = latestAction === null ? null : observedMs - latestMs;
  const status =
    ageMs === null
      ? 'unknown'
      : ageMs / 60_000 >= staleMinutes
        ? 'stale'
        : 'recent';
  return {
    repo,
    observedAt: new Date(observedMs).toISOString(),
    staleMinutes,
    latestAction,
    ageMs,
    status,
  };
}
