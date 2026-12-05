/**
 * @typedef {object} TranscriptCall Tool declaration in an assistant response.
 * @property {number} entry Position of the assistant response.
 * @property {number} generation Position of the generation that owns it.
 * @property {string} callId Identity carried through task and result.
 * @property {string} name Tool name.
 */

/**
 * @typedef {object} TranscriptTask Task created for a declared call.
 * @property {number} id Task position, used as its identity in the slice.
 * @property {string} callId Call that created the task.
 * @property {number} owner Owning generation position.
 * @property {number} assistant Declaring assistant position.
 * @property {number} result Recorded result position.
 */

/**
 * @typedef {object} TranscriptResult Recorded completion, successful or not.
 * @property {number} entry Result position.
 * @property {number} task Matching task identity.
 * @property {string} callId Matching call identity.
 * @property {string} name Tool name on the result.
 * @property {boolean} isError Whether the tool reported failure.
 */

/** @typedef {Pick<TranscriptTask, 'assistant' | 'result'> & Pick<TranscriptResult, 'task' | 'name' | 'isError'>} SettledCall */

/**
 * Reconcile one complete transcript slice without changing it. A result is
 * evidence that a call finished, not that any external effect was accepted.
 * @param {readonly TranscriptCall[]} calls All declared calls in the slice.
 * @param {readonly TranscriptTask[]} tasks All matching tasks, in any array order.
 * @param {readonly TranscriptResult[]} results All results, in the desired output order.
 * @returns {SettledCall[]} Joined evidence in result order.
 * @throws {Error} When identities, ordering, or coverage are ambiguous or unfinished.
 */
export function settledCalls(calls, tasks, results) {
  /** @param {number} x Transcript position. @returns {boolean} Whether it is a valid position. */
  const id = (x) => Number.isSafeInteger(x) && x > 0;
  /** @param {unknown} x Tool name or call ID. @returns {boolean} Whether it is nonempty text. */
  const text = (x) => typeof x === 'string' && x.length > 0;
  /** Fail closed instead of reporting partial evidence. @type {() => never} */
  const fail = () => {
    throw Error('Ambiguous or unfinished tool history');
  };
  /**
   * Index a transcript table without silently overwriting duplicate entries.
   * @template Row
   * @template {keyof Row} Key
   * @param {readonly Row[]} rows Transcript table.
   * @param {Key} key Identity field to index.
   * @returns {Map<Row[Key], Row>}
   */
  const unique = (rows, key) => {
    const m = new Map(rows.map((x) => [x[key], x]));
    if (m.size !== rows.length) fail();
    return m;
  };
  const byCall = unique(calls, 'callId'),
    byTask = unique(tasks, 'id');
  unique(results, 'entry');
  unique(results, 'task');
  unique(results, 'callId');
  if (calls.length !== tasks.length || tasks.length !== results.length) fail();
  // Equal counts plus unique keys and reciprocal links establish a one-to-one
  // match. Array positions can't establish that match when tools run in parallel.
  return results.map((r) => {
    const c = byCall.get(r.callId),
      t = byTask.get(r.task);
    if (
      !c ||
      !t ||
      !id(c.entry) ||
      !id(c.generation) ||
      !id(t.id) ||
      !id(r.entry) ||
      !(c.generation < c.entry && c.entry < t.id && t.id < r.entry) ||
      !text(c.callId) ||
      !text(c.name) ||
      c.name !== r.name ||
      t.callId !== r.callId ||
      t.assistant !== c.entry ||
      t.owner !== c.generation ||
      t.result !== r.entry ||
      typeof r.isError !== 'boolean'
    )
      fail();
    return {
      assistant: c.entry,
      task: t.id,
      result: r.entry,
      name: c.name,
      isError: r.isError,
    };
  });
}
