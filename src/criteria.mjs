/** A review of one complete ticket revision, not an admission.
 * @typedef {{url:string, revision:string, complete:true, criteria: {id:string,state:string,evidence?:string,blocker?:string}[]}} Inventory
 */

/** Return null for unknown coverage, [] for complete coverage, otherwise only
 * the requirements the reviewer marked open. Never parse a ticket or handback.
 * @param {{url:string,revision?:string}} row
 * @param {Inventory | undefined} inventory
 * @returns {string[] | null}
 */
function remaining(row, inventory) {
  if (
    !row.revision ||
    inventory?.revision !== row.revision ||
    inventory.url !== row.url ||
    inventory.complete !== true ||
    !Array.isArray(inventory.criteria) ||
    !inventory.criteria.length
  )
    return null;

  const ids = new Set(),
    proofs = new Set(),
    work = [];
  for (const c of inventory.criteria) {
    if (
      typeof c?.id !== 'string' ||
      !c.id.trim() ||
      c.id !== c.id.trim() ||
      ids.has(c.id)
    )
      return null;
    ids.add(c.id);
    if (c.state === 'open') {
      if ('evidence' in c || 'blocker' in c) return null;
      work.push(c.id);
      continue;
    }
    let proof;
    if (c.state === 'done' && !('blocker' in c)) {
      proof = c.evidence;
      // Cite an artifact section or digest; a prose verdict is not a locator.
      if (
        typeof proof !== 'string' ||
        !/^(?:[^\s#]+#[^\s#]+|sha256:[a-f0-9]{64})$/.test(proof)
      )
        return null;
    } else if (c.state === 'blocked' && !('evidence' in c)) {
      proof = typeof c.blocker === 'string' ? c.blocker.trim() : '';
    } else return null;
    if (!proof || proofs.has(proof)) return null;
    proofs.add(proof);
  }
  return work;
}

/** Intersect the reviewed inventory with the ordinary selector. A selection
 * fence (including a visited ID) is not proof of requirement coverage.
 * @param {readonly import('./picker.mjs').TicketRow[]} rows
 * @param {import('./picker.mjs').Selection} ranked
 * @param {Record<string,Inventory>} inventories
 */
export function screen(rows, ranked, inventories) {
  const work = new Map(),
    unresolved = [],
    revisions = Object.create(null);
  const skipped = [...ranked.skipped],
    permitted = new Set(ranked.remaining);
  for (const row of rows) {
    revisions[row.id] = row.revision ?? null;
    const inventory =
      inventories &&
      !Array.isArray(inventories) &&
      Object.hasOwn(inventories, row.id)
        ? inventories[row.id]
        : undefined;
    const open = remaining(row, inventory);
    if (open === null || open.length) unresolved.push(row.id);
    if (open?.length)
      work.set(row.id, { id: row.id, url: row.url, work: open });
    else if (permitted.has(row.id))
      skipped.push({
        id: row.id,
        reason:
          open === null
            ? 'criterion review required'
            : 'all criteria accounted for',
      });
  }
  const eligible = ranked.remaining.filter((id) => work.has(id));
  return {
    next: work.get(eligible[0]) ?? null,
    remaining: eligible,
    skipped,
    unresolved,
    revisions,
  };
}
