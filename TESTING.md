# Testing Pi Ticket Launcher

## Unit suite

The automated unit tests live beside the implementation in [src/](src/). From the repository root, run:

```sh
bun run test
```

This runs every `src/*-test.mjs` file with Bun's test runner. The CLI subprocesses and synthetic `gh` also run on Bun; no Node executable is needed for this suite. [GitHub Actions](.github/workflows/ci.yml) runs the same command on pushes and pull requests. The separate real Pi install check still uses Pi's supported Node runtime. The tests use local fixtures and do not require a GitHub token, a Pi login or a live board.

### Which file should I open?

| If you're checking… | Start here |
| --- | --- |
| What happens when someone previews, confirms or cancels a ticket, or the ticket gains a hold after preview | [commands-test.mjs](src/commands-test.mjs) |
| Which ticket wins when priorities, sequence, dependencies, holds or allowed scope differ | [picker-test.mjs](src/picker-test.mjs) |
| What happens when GitHub returns incomplete data, a read times out, or a saved ticket becomes ineligible before resume | [picker-fault-test.mjs](src/picker-fault-test.mjs) |
| Whether separate CLI runs preserve pending review, reject stale resolution, and distinguish a failed read from an empty queue | [review-cli-test.mjs](src/review-cli-test.mjs) (synthetic `gh` and temporary state) |

To run just one file, pass its path to Bun. For example:

```sh
bun test ./src/commands-test.mjs
```

The command unit tests call the registered handlers with a stand-in for Pi. The picker tests control the input so that the expected issue or refusal is reproducible.

## Real Pi installation smoke test

Install Pi 1.6.0 if it is not already on your PATH (this setup step requires network access):

```sh
npm install --global --ignore-scripts @earendil-works/pi-coding-agent@1.6.0
```

Then, from the repository root:

```sh
python3 test/install-smoke.py
```

The smoke test uses only Python's standard library and invokes the actual `pi` executable found on PATH. It rejects versions other than 1.6.0. CI runs this command in a separate job after installing that exact Pi version; the existing unit suite remains unchanged.

The test:

- Creates temporary HOME, PI_CODING_AGENT_DIR and an empty working directory outside the checkout. It does not inherit API credentials or the operator's Pi configuration.
- Runs `pi install` on this checkout as a user package, not a project-local package.
- Starts a fresh, in-memory, offline RPC session with tools disabled and no explicit extension flag.
- Requests `get_commands` and waits for successful discovery of both `ticket-next` and `ticket-work` before submitting a preview.
- Uses a local executable named `gh` on PATH to serve a complete one-issue GraphQL fixture for `example/widgets#42`, including labels, dependency counts and pagination metadata. Unexpected GitHub arguments fail rather than reaching a real GitHub CLI.
- Invokes `/ticket-next example/widgets` and requires both the exact issue URL in an informational notification and a successful prompt response with disposition `handled` (no model run). It rejects observed model/tool activity and checks that exactly one fixture read occurred.
- Applies finite subprocess/RPC deadlines, reports protocol and stderr diagnostics on failure, detects unexpected EOF, and closes stdin for shutdown with bounded terminate/kill escalation. Temporary files are removed afterward.

No live GitHub credentials, provider credentials or model calls are needed. Pi runs with `--offline` and `PI_OFFLINE=1` to disable automatic network activity; the GitHub read is replaced locally. This is not an operating-system network sandbox.

A pass covers real user-package installation, automatic extension discovery, command registration and the preview path through the real picker. It does not cover published tarball contents, live GitHub boards, interactive confirmation/work execution, or the terminal helper opening Pi. `ticket-work` is discovered but not executed because it requires interactive Pi.

For interactive changes, also try the [local extension instructions](USAGE.md) in a disposable Pi session against a repository you can read.

Every change needs relevant validation. Tests may be written before or after implementation. See [CONTRIBUTING.md](CONTRIBUTING.md) for what to include in a pull request.
