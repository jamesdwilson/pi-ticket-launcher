# Using the ticket commands

Library consumers may import `settledCalls` from `pi-ticket-launcher/src/settled-calls.mjs` to audit a complete slice of a single owner's tool history. Pass calls `{generation,entry,callId,name}`, completed model tool tasks `{id,owner,assistant,callId,result}`, and result messages `{entry,task,name,callId,isError}`. Numeric IDs share one increasing sequence. It returns the matched evidence or throws on missing, duplicate or inconsistent links; supply **all** records, not just successful calls. This proves bookkeeping only: a failed tool may already have changed external state. It neither authorises work nor starts a session.

To try the checkout without installing it, launch interactive Pi in the workspace where you intend to work:

```sh
pi -e /absolute/path/to/pi-ticket-launcher/extensions/tickets.ts
```

Install the tagged Git package with `pi install git:github.com/jamesdwilson/pi-ticket-launcher@v0.1.0` and start Pi normally. The optional shell helper is described in the README. Use an existing `gh` installation with read access to the GitHub repository and, if specified, its project. Neither command takes a token or changes the session's provider.

- `/ticket-next OWNER/REPO [BOARD]` displays the highest-ranked eligible open issue, or reports that none is eligible. It does not start a turn or reserve the issue.
- `/ticket-work OWNER/REPO ISSUE [BOARD]` asks for confirmation in an idle interactive session. After confirmation it reads the queue again. Only if that exact issue is eligible does it submit a user request for that issue to the current session. Cancel to submit nothing. It never advances to another ticket.

Use positive numbers for ISSUE and BOARD (the GitHub Project number under OWNER). For example, preview with `/ticket-next example/widgets 3`, then request `/ticket-work example/widgets 42 3`. Repeat the board number to apply the same board restrictions; omitting it checks repository eligibility only. The launcher does not change directories or write to GitHub. A confirmed request starts normal agent work with the current workspace and tools.

## Optional supervisor review state

Use the `pi-tickets` npm bin (or replace `pi-tickets` below with `node bin/pi-tickets.mjs` from the package checkout):

```sh
pi-tickets review scan review-state.json example/paper-kites 3
pi-tickets review resolve review-state.json example/paper-kites 3 TOKEN
```

Copy `TOKEN` from the scan only after reviewing that snapshot. Omit `3` from both commands for repository-only selection. Use one state file per GitHub.com repository and optional board, spelling the repository the same way each time. Keep the file in a trusted, persistent directory that already exists, outside tracked project files. Run commands serially with a single writer.

- `scan` prints JSON and atomically records the observed snapshot. Check `status` independently of `next`: `pending` means review is outstanding even if `next` is null, and it can coexist with an eligible ticket. Any public picker skip can trigger review. `clear` means no skipped tickets or carried review were observed, not that work or review elsewhere is finished.
- `resolve` acknowledges the whole current snapshot locally, not an individual issue. It re-reads the source and rejects stale tokens. An observed change replaces the token and opens review if there are skips; an already pending review stays pending even if the new `skipped` list is empty. The list describes the current read, not historical skips. Repeating an unchanged scan or a successful resolution with the same token is safe.
- Source read errors exit nonzero and leave the last saved observation intact. Retry the command after the source recovers; do not interpret an error or an old state file as a fresh result. A stale resolution attempt can record the newly observed snapshot, but never resolves it; scan again before acknowledging it.

The guarantee is limited to observed picker inputs and decisions and to state retained across process restarts. This does not track edits the picker cannot see (such as issue body changes), changes that happen and revert between reads, or provide a transactional GitHub snapshot. The helper does not grant permission, change GitHub, monitor in the background, or start Pi. `preview` and `open` neither read nor write review state.

From the checkout, run `npm test` to execute the Node tests without GitHub access.
