import fs from 'node:fs/promises';
import path from 'node:path';
import { screen } from './criteria.mjs';

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

/**
 * @typedef {object} SourceConfig Where to look for tickets. A local folder takes precedence over GitHub.
 * @property {string} cwd Base directory for a relative local folder.
 * @property {{local?: string, repo?: string, board?: string | number}} queue Source settings; GitHub requires OWNER/REPO.
 */

/**
 * @typedef {object} TicketRef The identity shown to the operator, without issue contents.
 * @property {string} id GitHub issue number as text, or a local Markdown filename.
 * @property {string[]} [work] Only these reviewed open criteria may be assigned.
 * @property {string} url Canonical issue URL or absolute local file path.
 */

/**
 * @typedef {TicketRef & TicketSignals} TicketRow A source row ready for the pure selection step.
 */

/**
 * @typedef {object} TicketSignals Signals used for ordering and exclusion.
 * @property {string} [revision] Current ticket revision.
 * @property {number} rank Source order used when priority and sequence tie.
 * @property {string[]} [labels] Normalized label names; a missing list supplies no label hold.
 * @property {string[]} blockers URLs of dependencies that aren't closed.
 * @property {string} [status] Normalized project status, if supplied.
 * @property {string} [lifecycle] Normalized project lifecycle, if supplied.
 * @property {unknown} [priority] Raw board priority or priority label; unrecognized values sort last.
 * @property {unknown} [sequence] Raw board sequence; only finite numbers participate.
 * @property {boolean} [unboarded] A requested board has no matching card for this issue.
 * @property {boolean} [board] This read requested board membership and status checks.
 * @property {boolean} [local] This row came from a local folder.
 */

/**
 * @typedef {object} SelectionPolicy Additional restrictions supplied by the caller, not by GitHub.
 * @property {readonly string[] | 'project'} [allowed] Explicit ticket IDs, or no per-ID restriction for a project.
 * @property {Readonly<Record<string, string>>} [held] Written hold reasons keyed by ticket ID.
 * @property {Record<string,import('./criteria.mjs').Inventory>} [inventories] Reviewed criterion inventories.
 * @property {readonly string[]} [visited] IDs already handled under this admission.
 */

/**
 * @typedef {object} Selection Result of ranking and screening one complete source read.
 * @property {string[]} [unresolved] Open or unaccounted requirements, irrespective of admission.
 * @property {TicketRef | null} next First eligible ticket, if any.
 * @property {string[]} remaining All eligible IDs in order, including next.
 * @property {{id: string, reason: string}[]} skipped First exclusion reason for each ineligible ticket.
 */

/**
 * @callback TicketReader Read and select from a source; in-memory readers may return synchronously.
 * @param {SourceConfig} config Source to read.
 * @param {SelectionPolicy} [policy] Further restrictions on eligibility.
 * @returns {Selection | Promise<Selection>}
 */

/**
 * @callback GitHubReader JSON transport, injectable so tests never need GitHub credentials.
 * @param {string[]} args Arguments to gh, without the executable name.
 * @returns {Promise<unknown>} Wire data, not yet checked by the source reader.
 */

/**
 * @typedef {object} BoardItem Expected gh project item fields. Drafts and non-issue cards aren't ranked.
 * @property {{type?: string, repository?: string, number?: number}} content Card identity as reported by gh.
 * @property {unknown} [status] Project status field.
 * @property {unknown} [lifecycle] Project lifecycle field.
 * @property {unknown} [priority] Project priority field.
 * @property {unknown} [sequence] Project sequence field.
 */

/** @typedef {{items: BoardItem[], totalCount: number}} BoardResponse */

/**
 * @typedef {object} IssueNode Expected GraphQL fields for one open issue.
 * @property {string} [updatedAt] Issue revision timestamp.
 * @property {number} number Issue number in the queried repository.
 * @property {string} url Canonical issue URL.
 * @property {{totalCount: number, nodes: {name: string}[]}} labels Label connection; count detects truncation.
 * @property {{totalCount: number, nodes: {state: string, url: string}[]}} blockedBy Dependency connection; also checked for truncation.
 */

/**
 * @typedef {object} IssuePage One page of the open issue connection.
 * @property {IssueNode[]} nodes Issue rows on this page.
 * @property {number} totalCount Open issue count across all pages.
 * @property {{hasNextPage: boolean, endCursor: string | null}} pageInfo Continuation information.
 */

/** @typedef {{errors?: unknown, data?: {repository?: {issues?: IssuePage}}}} GraphQLResponse */

const exec = promisify(execFile);
const repoRE = /^[\w.-]+\/[\w.-]+$/;

/** @param {unknown} v Raw label or board field. @returns {string} Comparison text. */
const norm = (v) =>
  String(v ?? '')
    .trim()
    .toLowerCase();

/** @param {unknown} v Raw priority. @returns {number} Sort key, lowest first. */
const priority = (v) =>
  /** @type {Record<string, number | undefined>} */ ({
    urgent: 0,
    high: 1,
    medium: 2,
    normal: 2,
    low: 3,
  })[norm(v)] ??
  (/^(?:p)?\d+$/.test(norm(v)) ? Number(norm(v).replace(/^p/, '')) : Infinity);

/**
 * Run gh directly (no shell), with bounded output and no interactive prompts.
 * @param {string[]} args gh arguments.
 * @param {{host?: string}} [options] Optional host override for both gh commands and API calls.
 * @returns {Promise<unknown>} Parsed JSON; command and parse failures propagate.
 */
export async function gh(args, { host } = {}) {
  if (host && args[0] === 'api') args = [...args, '--hostname', host];
  const r = await exec('gh', args, {
    timeout: 25000,
    maxBuffer: 16 * 1024 * 1024,
    env: {
      ...process.env,
      GH_PROMPT_DISABLED: '1',
      ...(host ? { GH_HOST: host } : {}),
    },
  });
  return JSON.parse(r.stdout);
}

/**
 * Read ticket metadata, not issue bodies. Don't return a partial queue: missing
 * membership, labels or blockers could make an unsafe ticket look eligible.
 * @param {SourceConfig} c Source configuration.
 * @param {GitHubReader} [api] Optional replacement for the gh transport.
 * @returns {Promise<TicketRow[]>}
 */
export async function source(c, api = gh) {
  const q = c.queue;
  if (!q) throw Error('No ticket source registered');
  if (q.local) {
    // A matching filename isn't enough: don't follow links or treat directories as tickets.
    const folder = path.resolve(c.cwd, q.local),
      files = (await fs.readdir(folder, { withFileTypes: true }))
        .filter((x) => x.isFile())
        .map((x) => x.name)
        .filter((x) => /^[\w-]+\.md$/.test(x))
        .sort();
    return Promise.all(
      files.map(async (x, i) => ({
        revision: (
          await fs.lstat(path.join(folder, x), { bigint: true })
        ).ctimeNs.toString(),
        id: x,
        url: path.join(folder, x),
        rank: i,
        labels: [],
        blockers: [],
        status: 'local',
        local: true,
      })),
    );
  }
  // Keep the existing repository validation at the wire boundary. The assertion
  // describes the string input contract; it does not coerce the caller's value.
  if (!repoRE.test(/** @type {string} */ (q.repo)))
    throw Error('Invalid repository');
  const [owner, repo] = /** @type {string} */ (q.repo).split('/');

  /** @returns {Promise<Map<number, BoardItem & {rank: number}> | null>} Cards by issue number, or null if no board was requested. */
  const board = async () => {
    if (!q.board) return null;
    // Wire assertions describe the expected fields; the checks below still reject incomplete reads.
    const b = /** @type {BoardResponse} */ (
      await api([
        'project',
        'item-list',
        String(q.board),
        '--owner',
        owner,
        '--limit',
        '10000',
        '--format',
        'json',
      ])
    );
    if (
      !Array.isArray(b.items) ||
      !Number.isSafeInteger(b.totalCount) ||
      b.items.length !== b.totalCount ||
      b.items.some(
        (x) =>
          !x.content?.type ||
          x.content.type === 'REDACTED' ||
          x.content.type === 'Redacted',
      )
    )
      throw Error('Incomplete project board');
    // Validate the entire board before filtering: a redacted card could belong to this repo.
    /** @type {[number, BoardItem & {rank: number}][]} */
    const cards = b.items.flatMap((x, i) =>
      x.content.repository === q.repo && x.content.type === 'Issue'
        ? [[/** @type {number} */ (x.content.number), { ...x, rank: i }]]
        : [],
    );
    // The tuple assertion above describes an issue card; check its number before returning the map.
    const m = new Map(cards);
    if (
      m.size !== cards.length ||
      cards.some(([n]) => !Number.isSafeInteger(n) || n < 1)
    )
      throw Error('Ambiguous project board');
    return m;
  };

  /** @returns {Promise<IssueNode[]>} Open issues across all pages, before per-issue checks. */
  const issues = async () => {
    /** @type {string | null} */
    let cursor = null;
    /** @type {IssueNode[]} */
    const out = [];
    /** @type {number | undefined} */
    let count;
    /** @type {Set<string | null>} */
    const seen = new Set();
    do {
      const query =
        'query($owner:String!,$repo:String!,$cursor:String){repository(owner:$owner,name:$repo){issues(first:75,states:OPEN,after:$cursor){totalCount pageInfo{endCursor hasNextPage} nodes{number url updatedAt labels(first:100){totalCount nodes{name}} blockedBy(first:100){totalCount nodes{state url}}}}}}';
      const r = /** @type {GraphQLResponse} */ (
        await api([
          'api',
          'graphql',
          '-f',
          'query=' + query,
          '-f',
          'owner=' + owner,
          '-f',
          'repo=' + repo,
          ...(cursor ? ['-f', 'cursor=' + cursor] : []),
        ])
      );
      const page = r?.data?.repository?.issues;
      if (
        r.errors ||
        !page ||
        !Array.isArray(page.nodes) ||
        typeof page.pageInfo?.hasNextPage !== 'boolean' ||
        !Number.isSafeInteger(page.totalCount) ||
        page.totalCount < 0
      )
        throw Error('Incomplete issues');
      // A moving count or repeated cursor invalidates the read rather than quietly dropping issues.
      count ??= page.totalCount;
      if (count !== page.totalCount)
        throw Error('Issue list changed; retry read');
      out.push(...page.nodes);
      cursor = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
      if (page.pageInfo.hasNextPage && (!cursor || seen.has(cursor)))
        throw Error('Incomplete issue pagination');
      seen.add(cursor);
    } while (cursor);
    if (
      out.length !== count ||
      new Set(out.map((x) => x.number)).size !== count
    )
      throw Error('Incomplete issue set');
    return out;
  };
  // These reads are independent. Join by issue number only after both have finished.
  const [b, rows] = await Promise.all([board(), issues()]);
  return rows.map((x) => {
    if (
      !Number.isSafeInteger(x.number) ||
      x.number < 1 ||
      x.url?.toLowerCase() !==
        (
          'https://github.com/' +
          q.repo +
          '/issues/' +
          x.number
        ).toLowerCase() ||
      !Array.isArray(x.labels?.nodes) ||
      x.labels.nodes.some(
        (l) => typeof l?.name !== 'string' || !l.name.trim(),
      ) ||
      !Array.isArray(x.blockedBy?.nodes) ||
      x.labels.nodes.length !== x.labels.totalCount ||
      x.blockedBy.nodes.length !== x.blockedBy.totalCount ||
      x.blockedBy.nodes.some((d) => !d?.state || !d.url)
    )
      throw Error('Incomplete dependencies or labels');
    // Dependencies can belong to other repositories. Only closed ones stop blocking work.
    const a = b?.get(x.number),
      labels = x.labels.nodes.map((l) => norm(l.name));
    return {
      id: String(x.number),
      revision: Number.isFinite(Date.parse(x.updatedAt ?? ''))
        ? x.updatedAt
        : undefined,
      url: x.url,
      labels,
      blockers: x.blockedBy.nodes
        .filter((d) => d.state !== 'CLOSED')
        .map((d) => d.url),
      status: norm(a?.status),
      lifecycle: norm(a?.lifecycle),
      priority: a?.priority ?? labels.find((l) => /^p\d+$/.test(l)),
      sequence: a?.sequence,
      rank: a?.rank ?? x.number,
      unboarded: !!b && !a,
      board: !!b,
    };
  });
}

/**
 * Rank a copy of the rows and report eligibility. GitHub state can rank or
 * exclude work, but it never gives the launcher permission to start it.
 * @param {readonly TicketRow[]} rows Normalized source data; never mutated here.
 * @param {SelectionPolicy} [policy] Caller-supplied restrictions.
 * @returns {Selection}
 */
export function rank(rows, { allowed, held = {}, visited = [] } = {}) {
  if (allowed !== undefined && allowed !== 'project' && !Array.isArray(allowed))
    throw Error('Bad queue scope');
  const skipped = [],
    ok = [];
  /** @param {unknown} x Raw sequence. @returns {number} Sort key, lowest first. */
  const seq = (x) =>
    typeof x === 'number' && Number.isFinite(x) ? x : Infinity;
  for (const x of [...rows].sort(
    (a, b) =>
      priority(a.priority) - priority(b.priority) ||
      seq(a.sequence) - seq(b.sequence) ||
      a.rank - b.rank ||
      a.id.localeCompare(b.id),
  )) {
    const deny = x.labels?.find((l) =>
      /^(?:(?:status|state)\s*:\s*)?(?:blocked|on hold|hold|paused|needs[- ]human|needs[- ]review|in review|awaiting review|quarantined|wontfix|do not start)$/.test(
        l.replace(/[-_]+/g, ' '),
      ),
    );
    // The order here is also the explanation order. Prefer a written hold over board metadata.
    const why =
      held[x.id] ||
      (visited.includes(x.id) ? 'already handled in this admission' : null) ||
      (x.blockers.length ? 'depends on ' + x.blockers.join(', ') : null) ||
      deny ||
      (x.unboarded ? 'missing board membership' : null) ||
      (x.board &&
      !['todo', 'ready', 'in progress', 'in-progress'].includes(
        /** @type {string} */ (x.status),
      )
        ? 'board status: ' + (x.status || 'unset')
        : null) ||
      ([
        'paused',
        'accepted',
        'waiting approval',
        'quarantined',
        'blocked',
        'in review',
        'completed',
      ].includes(/** @type {string} */ (x.lifecycle))
        ? 'lifecycle: ' + x.lifecycle
        : null) ||
      (Array.isArray(allowed) && !allowed.includes(x.id)
        ? 'outside admitted scope'
        : null);
    if (why) skipped.push({ id: x.id, reason: why });
    else ok.push(x);
  }
  return {
    next: ok[0] ? { id: ok[0].id, url: ok[0].url } : null,
    remaining: ok.map((x) => x.id),
    skipped,
  };
}

/** @param {readonly TicketRow[]} rows @param {SelectionPolicy} [policy] */
export function choose(rows, policy = {}) {
  return screen(rows, rank(rows, policy), policy.inventories ?? {});
}

/**
 * Take a fresh source read and apply the caller's selection policy.
 * @param {SourceConfig} c Source configuration.
 * @param {SelectionPolicy} [policy] Caller-supplied restrictions.
 * @returns {Promise<Selection>}
 */
export async function pick(c, policy) {
  const inventories = policy?.inventories ?? (await readInventories());
  return choose(await source(c), { ...policy, inventories });
}

/** Operator-supplied review only; never load policy or authority from a ticket. */
export async function readInventories() {
  const file = process.env.PI_TICKET_INVENTORIES;
  return file ? (JSON.parse(await fs.readFile(file, 'utf8')) ?? {}) : {};
}
