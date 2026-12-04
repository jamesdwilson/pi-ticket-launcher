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

From the checkout, run `bun run test` to execute the Node tests without GitHub access.
