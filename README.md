# Pi Ticket Launcher

[![CI](https://github.com/jamesdwilson/pi-ticket-launcher/actions/workflows/ci.yml/badge.svg)](https://github.com/jamesdwilson/pi-ticket-launcher/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Release](https://img.shields.io/github/v/release/jamesdwilson/pi-ticket-launcher)](https://github.com/jamesdwilson/pi-ticket-launcher/releases)
[![Pi package](https://img.shields.io/badge/Pi-extension-7057ff)](https://github.com/earendil-works/pi)

Give Pi a GitHub backlog and a scope of work. The launcher picks the highest-priority eligible issue and tells you why it skipped the others. A ticket waiting for review can stay at the top of your board without holding up an independent fix.

## Quick start

Review the source, then install the tagged package into [Pi](https://github.com/earendil-works/pi):

```sh
pi install git:github.com/jamesdwilson/pi-ticket-launcher@v0.1.0
```

Use a new Pi session or run `/reload`. For a first read-only look, type `/ticket-next OWNER/REPO` in Pi. GitHub selection uses [GitHub CLI](https://cli.github.com/); run `gh auth status` first. The account must be able to read the target repository and, if configured, its project board. Do not put a token in the project config.

From the matching project checkout, use `/ticket-work OWNER/REPO ISSUE` to take one specific issue. Pi asks for confirmation and reads eligibility again before sending work to the current session. [See command examples, including GitHub Projects boards.](USAGE.md)

### Optional shell helper

Already in Pi? Skip this part. From a terminal, the helper can print the ranked decision as JSON or bring up Pi interactively. Point it at this package checkout; keep your working directory in the target project.

```sh
node /path/to/pi-ticket-launcher/bin/pi-tickets.mjs preview OWNER/REPO
node /path/to/pi-ticket-launcher/bin/pi-tickets.mjs open OWNER/REPO
```

Both accept an optional board number. With no eligible ticket, `open` prints the result and exits without starting Pi. Otherwise it shows the selected issue and the command to take it, then opens Pi. Nothing is submitted until you use the command and confirm. Pi's package installer does not place this optional helper on your shell PATH.

Supervisors can opt in to [`pi-tickets review scan` and `review resolve`](USAGE.md#optional-supervisor-review-state) to keep pending review visible across process restarts. An empty launch queue is not proof that review is finished. The review commands never start Pi or grant work.

To check when someone last acted on a ticket, use [`pi-tickets progress`](USAGE.md#optional-progress-check) with an explicit local evidence file. It reports the age of the latest verified action for that repository without contacting GitHub or starting Pi.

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
    A[Read open issues and optional project board] --> B{Complete data?}
    B -- No --> E[Report a source error]
    B -- Yes --> C[Check scope, dependencies, holds and board status]
    C --> D{Any eligible tickets?}
    D -- No --> F[Report exclusions without starting work]
    D -- Yes --> G[Sort by priority, sequence, board rank and ID]
    G --> H[Return selected issue and skip reasons]
```

Board-backed selection recognises Todo, Ready and In Progress. An issue missing from the configured board is excluded. Without a board, the picker can use priority labels such as `P0` and `P1`. The reader checks pagination and rejects partial or redacted responses; it does not treat a failed read as an empty backlog.

## Where the extension fits

```mermaid
flowchart LR
    U[Person in a Pi session] --> X[Preview or take a ticket]
    X --> P[Shared ticket picker]
    P --> GH[GitHub via gh]
    P --> R[Show the eligible ticket]
    R --> C{Person confirms work?}
    C -- Yes --> W[Continue in the current Pi session]
    C -- No --> N[Leave session unchanged]
```

There is no second CLI to learn. The extension runs inside Pi and leaves provider selection and tool permissions with the host session. The public package covers selecting and taking a ticket. It does not install the private portfolio scheduler, supervise idle machines or promise automatic recovery after a crash.

## Tests

Run `bun run test` from the repository root. [Testing guide and test file index](TESTING.md).

## License and contributions

Pi Ticket Launcher is [MIT licensed](LICENSE). Clankers and humans are welcome. Every change must be validated by relevant tests. Write the tests before or after the implementation, whichever works for you. We follow [NCoC](CODE_OF_CONDUCT.md).

See [CONTRIBUTING.md](CONTRIBUTING.md) for the local checks and how to report a selection bug. This is an independent community package. Neither the Pi project nor GitHub operates the launcher.
