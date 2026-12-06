# Using the ticket commands

Library consumers may import `settledCalls` from `pi-ticket-launcher/src/settled-calls.mjs` to audit a complete slice of a single owner's tool history. Pass calls `{generation,entry,callId,name}`, completed model tool tasks `{id,owner,assistant,callId,result}`, and result messages `{entry,task,name,callId,isError}`. Numeric IDs share one increasing sequence. It returns the matched evidence or throws on missing, duplicate or inconsistent links; supply **all** records, not just successful calls. This proves bookkeeping only: a failed tool may already have changed external state. It neither authorises work nor starts a session.

Use the criterion-gated `main` branch; the older tagged release has no criterion gate. Remove any older installation of this launcher, review the source, then run these commands from the workspace where you intend to work:

```sh
pi install git:github.com/jamesdwilson/pi-ticket-launcher@main
export PI_TICKET_INVENTORIES=/absolute/path/to/review.json
pi
```

Use an existing [review JSON file](#required-criterion-review). Run preview, open, and Pi from the shell with that export; repeat the export in any new shell. For the user Git install above, invoke the optional helper by its **installed path**, not from a second checkout:

```sh
launcher="${PI_CODING_AGENT_DIR:-$HOME/.pi/agent}/git/github.com/jamesdwilson/pi-ticket-launcher"
bun "$launcher/bin/pi-tickets.mjs" preview example/widgets 3
bun "$launcher/bin/pi-tickets.mjs" open example/widgets 3
```

`open` starts Pi with `-e` pointing to `extensions/tickets.ts` beside that helper's `bin` directory. The path must identify the same physical extension Pi auto-loads. A separate clone at the same SHA is still a second extension in Pi 1.6.0. If Pi warns about duplicate commands, quit: `/ticket-work` can fall through as model input instead of prompting for confirmation.

### Checkout-only alternative

With **no installed or auto-loaded copy** of this launcher in the active user profile or target project, set `launcher` to the absolute path of your reviewed gated checkout. Keep the inventory export above. From the target project, use the same helper commands above, **or** start `pi -e "$launcher/extensions/tickets.ts"` directly. Do not run `pi install` in this mode.

### In Pi

Use an existing `gh` installation with read access to the GitHub repository and, if specified, its project. Neither command takes a token or changes the session's provider.

- `/ticket-next OWNER/REPO [BOARD]` displays the highest-ranked eligible open issue, or reports that none is eligible. It does not start a turn or reserve the issue.
- `/ticket-work OWNER/REPO ISSUE [BOARD]` asks for confirmation in an idle interactive session. After confirmation it reads the queue again. Only if that exact issue is eligible does it submit a user request for that issue to the current session. Cancel to submit nothing. It never advances to another ticket.

Use positive numbers for ISSUE and BOARD (the GitHub Project number under OWNER). For example, preview with `/ticket-next example/widgets 3`, then request `/ticket-work example/widgets 42 3`. Repeat the board number to apply the same board restrictions; omitting it checks repository eligibility only. The launcher does not change directories or write to GitHub. A confirmed request starts normal agent work with the current workspace and tools.

## Required criterion review

Run `pi-tickets preview OWNER/REPO [BOARD]` to see issue IDs, source `revisions` (GitHub `updatedAt`), and `unresolved`. Inspect the actual requirements and latest handback yourself. Set `PI_TICKET_INVENTORIES` to the absolute path of your trusted review JSON before running Pi or the CLI. For example:

```json
{"42":{"url":"https://github.com/example/widgets/issues/42","revision":"2026-01-12T08:00:00Z","complete":true,"criteria":[
  {"id":"render the sample","state":"done","evidence":"review-17#sample-render"},
  {"id":"check print alignment","state":"open"},
  {"id":"publish the print","state":"blocked","blocker":"Print operator must approve the proof"}
]}}
```

`complete` attests that this is the **whole inventory**, not that the work is complete. Use unique descriptive IDs. Each `done` or `blocked` row needs its own specific evidence locator (`artifact#section` or `sha256:` plus 64 lowercase hex digits) or blocker. Only `open` IDs reach the assignment, subject to the normal holds and confirmation. Missing, inconsistent or stale review never authorizes work. No `next` with nonempty `unresolved` is not exhaustion. `review resolve` cannot dispose of an unresolved skipped issue. An empty unresolved set means accounted for in this source read, not product acceptance.

The launcher compares source identity/revision and validates the record shape, not the meaning of issue text or the truth of evidence. It cannot find a requirement omitted by a reviewer or detect independent artifact changes. Re-review rather than copying an old inventory to a new revision. Keep evidence out of version control; only reviewed criterion IDs go into the work message.

## Optional progress check

```sh
pi-tickets progress example/paper-kites evidence.json
```

Supply a local JSON array from a source you trust. For example:

```json
[
  {
    "repo": "example/paper-kites",
    "kind": "action",
    "issue": 42,
    "at": "2026-01-12T08:00:00Z",
    "verified": true
  },
  { "repo": "example/paper-kites", "kind": "check" }
]
```

Use `action` only for actual ticket work verified by your source. `verified` is the supplier's attestation, not independent verification by the launcher. Use a positive integer issue number and a UTC timestamp as shown (optional three-digit milliseconds). Checks, actions marked `verified: false`, and other repositories are ignored. Matching is case-insensitive.

The JSON result separates `observedAt` (this check's clock) from `latestAction` (the newest matching verified action, regardless of input order; first wins ties). `ageMs` is their difference. At 13:00 UTC on the example date the result is `stale`, even on the first check: the default threshold is 300 minutes inclusive. Pass a positive whole number of minutes after the file to override it. A newer action within the threshold is `recent`; no matching action means `unknown`, with null action and age. These three assessments exit 0. Unreadable or malformed input and invalid or future matching action times are errors, not fresh progress.

This is an observation about the supplied evidence, not a live backlog read, proof of inactivity, or permission to act. It writes no state, contacts no host, and starts no worker.

## Compare board review scopes

```sh
pi-tickets review batch example/paper-kites 3 17 42
```

Use this to compare the board-wide pick (`board`) with the result of restricting selection to each requested issue (`issues["17"]`, `issues["42"]`). Each result uses the usual preview fields and criterion gate. Restricting the scope never overrides a hold. The command reads the GitHub.com board, all open issue pages, and the configured criterion inventory once for the batch. These reads are not a transaction. A failed read exits nonzero without printing partial results.

The comparison neither updates review state nor authorizes a worker. No rows or inventories are cached for a later batch, scan, resolve, or work request.

## Optional supervisor review state

The `pi-tickets` executable requires Bun on PATH. From the package checkout you can replace `pi-tickets` below with `bun bin/pi-tickets.mjs`:

```sh
pi-tickets review scan review-state.json example/paper-kites 3
pi-tickets review resolve review-state.json example/paper-kites 3 TOKEN
```

Copy `TOKEN` from the scan only after reviewing that snapshot. Omit `3` from both commands for repository-only selection. Use one state file per GitHub.com repository and optional board, spelling the repository the same way each time. Keep the file in a trusted, persistent directory that already exists, outside tracked project files. Run commands serially with a single writer.

- `scan` prints JSON and atomically records the observed snapshot. Check `status` independently of `next`: `pending` means review is outstanding even if `next` is null, and it can coexist with an eligible ticket. Any public picker skip can trigger review. `clear` means no skipped tickets or carried review were observed, not that work or review elsewhere is finished.
- `resolve` acknowledges the whole current snapshot locally, not an individual issue. It re-reads the source and rejects stale tokens. An observed change replaces the token and opens review if there are skips; an already pending review stays pending even if the new `skipped` list is empty. The list describes the current read, not historical skips. Repeating an unchanged scan or a successful resolution with the same token is safe.
- Source read errors exit nonzero and leave the last saved observation intact. Retry the command after the source recovers; do not interpret an error or an old state file as a fresh result. A stale resolution attempt can record the newly observed snapshot, but never resolves it; scan again before acknowledging it.

The guarantee is limited to observed picker inputs and decisions and to state retained across process restarts. This does not track edits the picker cannot see (such as changes to external evidence), changes that happen and revert between reads, or provide a transactional GitHub snapshot. The helper does not grant permission, change GitHub, monitor in the background, or start Pi. `preview` and `open` neither read nor write review state.

From the checkout, run `bun run test` to execute the unit suite without GitHub access.
