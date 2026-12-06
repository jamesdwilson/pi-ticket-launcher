import { test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Register a CLI scenario with its own directory, including cleanup on failure.
 * @param {string} name
 * @param {(dir: string) => Promise<void>} run
 */
export function cliTest(name, run) {
  test(name, async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ticket-cli-'));
    try {
      await run(dir);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
}
