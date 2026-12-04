# Testing Pi Ticket Launcher

The automated tests live beside the implementation in [src/](src/). From the repository root, run:

```sh
bun run test
```

This runs every `src/*-test.mjs` file using Node's built-in test runner. [GitHub Actions](.github/workflows/ci.yml) runs the same command with Node 24 and Bun on pushes and pull requests. The tests use local fixtures and do not require a GitHub token, a Pi login or a live board.

## Which file should I open?

| If you're checking… | Start here |
| --- | --- |
| What happens when someone previews, confirms or cancels a ticket, or the ticket gains a hold after preview | [commands-test.mjs](src/commands-test.mjs) |
| Which ticket wins when priorities, sequence, dependencies, holds or allowed scope differ | [picker-test.mjs](src/picker-test.mjs) |
| What happens when GitHub returns incomplete data, a read times out, or a saved ticket becomes ineligible before resume | [picker-fault-test.mjs](src/picker-fault-test.mjs) |

To run just one file, pass its path to Node. For example:

```sh
node --test src/commands-test.mjs
```

## What a pass tells you

The command tests call the registered handlers with a stand-in for Pi. The picker tests control the input so that the expected issue or refusal is reproducible. Passing this suite does not verify a real Pi install, a live GitHub board or the terminal helper opening Pi.

For a change to the installation or command wiring, also try the [local extension instructions](USAGE.md) in a disposable Pi session. Run `/ticket-next OWNER/REPO` against a repository you can read and check the result against its open issues.

Every change needs relevant validation. Tests may be written before or after implementation. See [CONTRIBUTING.md](CONTRIBUTING.md) for what to include in a pull request.
