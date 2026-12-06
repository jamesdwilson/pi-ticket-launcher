# Pi Ticket Launcher

[![CI](https://github.com/jamesdwilson/pi-ticket-launcher/actions/workflows/ci.yml/badge.svg)](https://github.com/jamesdwilson/pi-ticket-launcher/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Release](https://img.shields.io/github/v/release/jamesdwilson/pi-ticket-launcher)](https://github.com/jamesdwilson/pi-ticket-launcher/releases)
[![Pi package](https://img.shields.io/badge/Pi-extension-7057ff)](https://github.com/earendil-works/pi)

Give Pi a GitHub backlog and a scope of work. The launcher picks the highest-priority eligible issue and tells you why it skipped the others. A ticket waiting for review can stay at the top of your board without holding up an independent fix.

## Why I built this

On a good day, I could give Pi a project and come back to finished work. On a bad day, I’d ask what it was working on and find out it had been idle for hours. I’d already put the work in GitHub and ordered the tickets. Somehow I was back in chat, picking the next one by hand.

The frustrating case was a ticket waiting for my review. I wanted that change to wait. I also wanted Pi to notice the independent fix two rows down. If that fix was in scope, why did I have to come back and point at it? And if nothing could move, I wanted to know which decision was mine to make.

That’s why the launcher shows its reasoning in terms I can check against the board: which ticket it picked, which ones it skipped, and why. If it can’t read GitHub, it says so. When I ask how long it’s been since work moved, the clock runs from the last verified action on a ticket. Checking the queue again doesn’t reset it. That gives me enough information to step in when I’m needed and stay out of the way when I’m not.

## Quick start

Use the criterion-gated `main` branch, not the older ungated release. Review that source and install it into [Pi](https://github.com/earendil-works/pi). Remove any older installation of the launcher first. From the target project:

```sh
pi install git:github.com/jamesdwilson/pi-ticket-launcher@main
export PI_TICKET_INVENTORIES=/absolute/path/to/review.json
pi
```

Point the export at an existing [review JSON file](USAGE.md#required-criterion-review) and start Pi from that shell so it inherits the inventory. For a first read-only look, type `/ticket-next OWNER/REPO` in Pi. GitHub selection uses [GitHub CLI](https://cli.github.com/); run `gh auth status` first. The account must be able to read the target repository and, if configured, its project board. Do not put a token in the project config.

From the matching project checkout, use `/ticket-work OWNER/REPO ISSUE` to take one specific issue. Pi asks for confirmation and reads eligibility again before sending work to the current session. [See command examples, including GitHub Projects boards.](USAGE.md)

### Optional shell helper

Already in Pi? Skip this part. The standalone helper requires Bun on PATH; the extension itself runs in Pi's runtime. For the user Git install above, run the helper from **the exact checkout Pi installed**. Stay in the target project's working directory and use the same Pi profile:

```sh
# In the same shell for preview, open, and the Pi session that open starts:
export PI_TICKET_INVENTORIES=/absolute/path/to/review.json
launcher="${PI_CODING_AGENT_DIR:-$HOME/.pi/agent}/git/github.com/jamesdwilson/pi-ticket-launcher"
bun "$launcher/bin/pi-tickets.mjs" preview OWNER/REPO
bun "$launcher/bin/pi-tickets.mjs" open OWNER/REPO
```

Both accept an optional board number. With no eligible ticket, `open` prints the result and exits without starting Pi. Otherwise it shows the selected issue and the command to take it, then opens Pi. Pi's package installer does not place this helper on your shell PATH.

`open` passes its own checkout's `extensions/tickets.ts` to Pi with `-e`. If Pi also auto-loads the installed extension, a **second clone, even at the same commit**, can cause duplicate registration in Pi 1.6.0: `/ticket-work` can become ordinary model input instead of a command with confirmation. If Pi reports a duplicate, quit without entering `/ticket-work`. To use a separate clone, follow the [checkout-only instructions](USAGE.md#checkout-only-alternative) instead; do not mix the two modes.

Supervisors can opt in to [`pi-tickets review scan` and `review resolve`](USAGE.md#optional-supervisor-review-state) to keep pending review visible across process restarts. An empty launch queue is not proof that review is finished. The review commands never start Pi or grant work.

To check when someone last acted on a ticket, use [`pi-tickets progress`](USAGE.md#optional-progress-check) with an explicit local evidence file. It reports the age of the latest verified action for that repository without contacting GitHub or starting Pi.

```mermaid
flowchart TD
    P[Read local evidence for the repository] --> V{Valid input?}
    V -- No --> E[Report an error]
    V -- Yes --> A{Any verified ticket action?}
    A -- No --> U[Unknown]
    A -- Yes --> T{Age of latest action at or above threshold?}
    T -- Yes --> S[Stale]
    T -- No --> R[Recent]
```

## What gets picked?

Suppose your board looks like this:

| Issue | Priority | Can Pi take it? |
| --- | --- | --- |
| #12: change the export format | P0 | No. The previous change is in review. |
| #18: update the importer | P0 | No. GitHub lists #12 as an open dependency. |
| #23: fix a misspelt option in help | P1 | Yes, if included in the operator's scope. |

The result is **#23**. Reordering the rows never clears a hold or grants permission. If #23 is outside scope too, the result is an empty eligible set. If GitHub cannot supply the dependency list, the result is an error: the launcher cannot determine eligibility.

```mermaid
flowchart TD
    A[Read GitHub issues and optional board] --> B{Complete data?}
    B -- No --> E[Report a source error]
    B -- Yes --> C[Sort by priority, sequence, source order and ID]
    C --> D[Check each issue against scope, holds, dependencies and status]
    D --> F{Any eligible issues?}
    F -- Yes --> G[Return the first eligible issue and reasons for skips]
    F -- No --> H[Return no selection and reasons for skips]
```

Board-backed selection recognises Todo, Ready and In Progress. An issue missing from the configured board is excluded. Without a board, the picker can use priority labels such as `P0` and `P1`. The reader checks pagination and rejects partial or redacted responses; it does not treat a failed read as an empty backlog.

## Where the extension fits

```mermaid
flowchart TD
    P["/ticket-next"] --> R[Read the queue and show the next eligible issue, if any]
    W["/ticket-work with an issue number"] --> I{Interactive session idle?}
    I -- Yes --> C{Confirm this issue?}
    C -- Yes --> V{Fresh read confirms this issue is eligible?}
    V -- Yes --> A{Session still idle?}
    A -- Yes --> S[Send this issue to the current Pi session]
    I -- No --> N[Do not submit work]
    C -- No --> N
    V -- No --> N
    A -- No --> N
```

There is no second CLI to learn. The extension runs inside Pi and leaves provider selection and tool permissions with the host session. The public package covers selecting and taking a ticket. It does not install the private portfolio scheduler, supervise idle machines or promise automatic recovery after a crash.

## Tests

Run `bun run test` from the repository root. [Testing guide and test file index](TESTING.md).

## License and contributions

Pi Ticket Launcher is [MIT licensed](LICENSE). Clankers and humans are welcome. Every change must be validated by relevant tests. Write the tests before or after the implementation, whichever works for you. We follow [NCoC](CODE_OF_CONDUCT.md).

See [CONTRIBUTING.md](CONTRIBUTING.md) for the local checks and how to report a selection bug. This is an independent community package. Neither the Pi project nor GitHub operates the launcher.
