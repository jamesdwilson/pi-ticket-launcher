#!/usr/bin/env python3
"""Real Pi user-package discovery smoke test; Python standard library only."""

from __future__ import annotations

import collections
import json
import os
from pathlib import Path
import re
import selectors
import shutil
import subprocess
import sys
import tempfile
import time
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
URL = "https://github.com/example/widgets/issues/42"
TIMEOUT = 45


def require(condition: object, message: str) -> None:
    """Keep smoke checks active even if Python is run with optimization."""
    if not condition:
        raise RuntimeError(message)


def run(command: list[str], cwd: Path, env: dict[str, str]) -> str:
    """Run a short setup command and keep its combined output for diagnostics."""
    try:
        result = subprocess.run(
            command,
            cwd=cwd,
            env=env,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            timeout=TIMEOUT,
            check=False,
        )
    except subprocess.TimeoutExpired as error:
        raise RuntimeError(
            f"Timed out after {TIMEOUT}s: {command!r}; output: {error.stdout!r}"
        ) from error
    require(
        result.returncode == 0,
        f"Command failed ({result.returncode}): {command!r}\n{result.stdout}",
    )
    return result.stdout


def stop(process: subprocess.Popen[bytes]) -> int:
    """Give RPC a chance to exit at EOF before escalating to terminate or kill."""
    try:
        process.stdin.close()
    except (OSError, ValueError):
        pass
    try:
        return process.wait(timeout=3)
    except subprocess.TimeoutExpired:
        process.terminate()
    try:
        return process.wait(timeout=3)
    except subprocess.TimeoutExpired:
        process.kill()
    return process.wait(timeout=3)


def exercise(pi: str, work: Path, env: dict[str, str]) -> None:
    """Discover the installed commands and preview a ticket without a model turn."""
    command = [pi, "--offline", "--mode", "rpc", "--no-session", "--no-tools"]
    process = subprocess.Popen(
        command,
        cwd=work,
        env=env,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    selector = selectors.DefaultSelector()
    pending: collections.deque[dict[str, Any] | None] = collections.deque()
    transcript = collections.deque(maxlen=40)
    buffers = {"stdout": b"", "stderr": b""}
    deadline = time.monotonic() + TIMEOUT
    try:
        for name, pipe in [("stdout", process.stdout), ("stderr", process.stderr)]:
            os.set_blocking(pipe.fileno(), False)
            selector.register(pipe, selectors.EVENT_READ, name)

        def send(record: dict[str, str]) -> None:
            """Write and flush one newline-delimited RPC request."""
            process.stdin.write(json.dumps(record).encode("utf-8") + b"\n")
            process.stdin.flush()

        def receive() -> dict[str, Any]:
            """Return the next validated stdout record while also draining stderr."""
            # Drain both pipes so a noisy child can't block while we're waiting
            # for stdout. Partial lines stay buffered across selector wakeups.
            while not pending:
                remaining = deadline - time.monotonic()
                require(remaining > 0, f"RPC deadline exceeded ({TIMEOUT}s)")
                events = selector.select(remaining)
                require(events, f"RPC deadline exceeded ({TIMEOUT}s)")
                for key, _ in events:
                    name = key.data
                    chunk = os.read(key.fileobj.fileno(), 65536)
                    if not chunk:
                        selector.unregister(key.fileobj)
                        if name == "stdout":
                            require(
                                not buffers[name],
                                f"Truncated RPC record: {buffers[name]!r}",
                            )
                            pending.append(None)
                        continue
                    buffers[name] += chunk
                    require(
                        len(buffers[name]) <= 1024 * 1024,
                        f"Oversized unterminated {name} record",
                    )
                    while b"\n" in buffers[name]:
                        line, buffers[name] = buffers[name].split(b"\n", 1)
                        text = line.decode("utf-8", errors="replace").rstrip("\r")
                        transcript.append(f"{name}: {text[:4000]}")
                        if name == "stdout":
                            record = json.loads(text)
                            require(
                                isinstance(record, dict), f"Not an RPC object: {text}"
                            )
                            pending.append(record)
            record = pending.popleft()
            require(
                record is not None, f"Unexpected Pi stdout EOF (exit={process.poll()})"
            )
            require(
                record.get("type")
                not in {
                    "agent_start",
                    "message_start",
                    "message_update",
                    "tool_execution_start",
                },
                f"Unexpected model/tool activity: {record!r}",
            )
            require(
                record.get("type") != "extension_error", f"Extension failed: {record!r}"
            )
            if record.get("type") == "response":
                require(
                    record.get("success") is True, f"RPC command failed: {record!r}"
                )
            return record

        # Do not send a prompt until discovery succeeds: an unknown slash
        # command must never fall through to a model prompt.
        send({"id": "discover", "type": "get_commands"})
        while True:
            record = receive()
            if record.get("type") == "response" and record.get("id") == "discover":
                require(
                    record.get("command") == "get_commands",
                    f"Wrong response: {record!r}",
                )
                commands = record.get("data", {}).get("commands", [])
                for name in ("ticket-next", "ticket-work"):
                    matches = [item for item in commands if item.get("name") == name]
                    require(
                        len(matches) == 1 and matches[0].get("source") == "extension",
                        f"Missing/ambiguous extension command {name}: {commands!r}",
                    )
                break

        send(
            {
                "id": "preview",
                "type": "prompt",
                "message": "/ticket-next example/widgets",
            }
        )
        # The notification and response are separate evidence; accept either order.
        notified = handled = False
        while not (notified and handled):
            record = receive()
            if (
                record.get("type") == "extension_ui_request"
                and record.get("method") == "notify"
            ):
                require(
                    record.get("message") == URL and record.get("notifyType") == "info",
                    f"Unexpected preview notification: {record!r}",
                )
                notified = True
            if record.get("type") == "response" and record.get("id") == "preview":
                require(
                    record.get("command") == "prompt", f"Wrong response: {record!r}"
                )
                require(
                    record.get("data", {}).get("disposition") == "handled",
                    f"Preview was not handled without a model run: {record!r}",
                )
                handled = True

        code = stop(process)
        require(code == 0, f"Pi exited with {code} after stdin EOF")
    except Exception as error:
        tail = "\n".join(transcript)
        stderr_tail = buffers["stderr"].decode("utf-8", errors="replace")
        raise RuntimeError(
            f"{error}\nCommand: {command!r}\nRecent RPC/stderr:\n{tail}\n{stderr_tail}"
        ) from error
    finally:
        try:
            if process.poll() is None:
                stop(process)
        finally:
            selector.close()
            for pipe in (process.stdin, process.stdout, process.stderr):
                pipe.close()


def main() -> None:
    """Install into a throwaway profile and verify exactly one offline source read."""
    pi = shutil.which("pi")
    require(
        pi is not None,
        "pi executable not found on PATH; install @earendil-works/pi-coding-agent@1.6.0",
    )
    pi = os.path.abspath(pi)
    with tempfile.TemporaryDirectory(prefix="pi-ticket-install-smoke-") as temporary:
        base = Path(temporary)
        home, agent, work, bin_dir = [
            base / name for name in ("home", "agent", "work", "bin")
        ]
        for directory in (home, agent, work, bin_dir):
            directory.mkdir()
        log = base / "gh.jsonl"
        fixture = {
            "data": {
                "repository": {
                    "issues": {
                        "totalCount": 1,
                        "pageInfo": {"endCursor": None, "hasNextPage": False},
                        "nodes": [
                            {
                                "number": 42,
                                "updatedAt": "2024-01-01T00:00:00Z",
                                "url": URL,
                                "labels": {"totalCount": 1, "nodes": [{"name": "P1"}]},
                                "blockedBy": {"totalCount": 0, "nodes": []},
                            }
                        ],
                    }
                }
            },
        }
        # This stand-in rejects unexpected commands instead of falling through to real gh.
        fake = bin_dir / "gh"
        fake.write_text(
            "#!" + sys.executable + "\n"
            "import json, sys\n"
            "from pathlib import Path\n"
            f"log = Path({str(log)!r})\n"
            "args = sys.argv[1:]\n"
            'with log.open("a") as output:\n'
            '    output.write(json.dumps(args) + "\\n")\n'
            'valid = (len(args) == 8 and args[:2] == ["api", "graphql"]\n'
            '         and args[2] == "-f" and args[3].startswith("query=")\n'
            '         and "blockedBy" in args[3] and "issues(" in args[3]\n'
            '         and args[4:] == ["-f", "owner=example", "-f", "repo=widgets"])\n'
            "if not valid:\n"
            '    sys.exit("fake gh: unexpected arguments: " + repr(args))\n'
            f"print({json.dumps(fixture)!r})\n",
            encoding="utf-8",
        )
        fake.chmod(0o755)
        # Deliberately do not inherit credentials, NODE_OPTIONS, proxy settings,
        # provider configuration, or the operator's Pi profile.
        inventory = base / 'inventories.json'
        inventory.write_text(json.dumps({'42': {'url': URL, 'revision': '2024-01-01T00:00:00Z', 'complete': True, 'criteria': [{'id':'sample','state':'open'}]}}))
        env = {
            'PI_TICKET_INVENTORIES': str(inventory),
            "PATH": str(bin_dir) + os.pathsep + os.environ.get("PATH", os.defpath),
            "HOME": str(home),
            "PI_CODING_AGENT_DIR": str(agent),
            "XDG_CONFIG_HOME": str(home / ".config"),
            "XDG_CACHE_HOME": str(home / ".cache"),
            "TMPDIR": str(base),
            "LANG": "C.UTF-8",
            "TERM": "dumb",
            "PI_OFFLINE": "1",
            "CI": "true",
            "NO_COLOR": "1",
            "GH_PROMPT_DISABLED": "1",
        }
        version = run([pi, "--version"], work, env).strip()
        require(
            re.search(r"(?<![\d.])1\.6\.0(?![\d.])", version),
            f"Expected real Pi 1.6.0 at {pi}; got {version!r}",
        )
        # No --local: install the checkout into this empty user profile.
        run([pi, "install", str(ROOT)], work, env)
        require(
            (agent / "settings.json").is_file(),
            "User installation did not create settings.json",
        )
        exercise(pi, work, env)
        calls = (
            [json.loads(line) for line in log.read_text(encoding="utf-8").splitlines()]
            if log.exists()
            else []
        )
        require(
            len(calls) == 1,
            f"Expected exactly one local GitHub fixture read; got {calls!r}",
        )
        print(
            f"PASS: {pi} ({version}); user-package discovery and ticket-next -> {URL}"
        )


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"INSTALL SMOKE FAILED: {error}", file=sys.stderr)
        sys.exit(1)
