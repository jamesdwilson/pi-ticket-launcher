// Read-only reconciliation of ONE ordered, complete slice of a tool transcript.
// The caller supplies ALL calls, model tool tasks and result messages for the slice.
// A recorded result (including an error) is evidence, not external effect acceptance.
export function settledCalls(calls, tasks, results) {
  const id = (x) => Number.isSafeInteger(x) && x > 0;
  const text = (x) => typeof x === 'string' && x.length > 0;
  const fail = () => {
    throw Error('Ambiguous or unfinished tool history');
  };
  const unique = (rows, key) => {
    const m = new Map(rows.map((x) => [x[key], x]));
    if (m.size !== rows.length) fail();
    return m;
  };
  const byCall = unique(calls, 'callId'), byTask = unique(tasks, 'id');
  unique(results, 'entry');
  unique(results, 'task');
  unique(results, 'callId');
  if (calls.length !== tasks.length || tasks.length !== results.length) fail();
  return results.map((r) => {
    const c = byCall.get(r.callId), t = byTask.get(r.task);
    if (
      !c || !t || !id(c.entry) || !id(c.generation) || !id(t.id) || !id(r.entry) ||
      !(c.generation < c.entry && c.entry < t.id && t.id < r.entry) ||
      !text(c.callId) || !text(c.name) || c.name !== r.name || t.callId !== r.callId ||
      t.assistant !== c.entry || t.owner !== c.generation || t.result !== r.entry ||
      typeof r.isError !== 'boolean'
    ) fail();
    return { assistant: c.entry, task: t.id, result: r.entry, name: c.name, isError: r.isError };
  });
}
