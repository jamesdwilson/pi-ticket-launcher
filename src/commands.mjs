import { pick } from './picker.mjs';

const repoName = /^[a-z\d][a-z\d-]*\/(?!\.{1,2}$)[\w.-]+$/i;
/** @param {string} s Issue or board argument. @returns {boolean} Whether it is a positive safe integer in decimal form. */
const positive = (s) => /^[1-9]\d*$/.test(s) && Number.isSafeInteger(Number(s));

/**
 * Hook up Pi's read-only preview and explicit, interactive work request.
 * @param {Pick<import('@earendil-works/pi-coding-agent').ExtensionAPI, 'registerCommand' | 'sendUserMessage'>} pi The only Pi operations this module needs.
 * @param {import('./picker.mjs').TicketReader} [read] Fresh selection reader; injectable for tests.
 * @returns {void}
 */
export function registerTickets(pi, read = pick) {
  for (const work of [false, true]) {
    const name = work ? 'ticket-work' : 'ticket-next';
    const usage = `/${name} OWNER/REPO${work ? ' ISSUE' : ''} [BOARD]`;
    pi.registerCommand(name, {
      description: usage,
      async handler(args, ctx) {
        if (work && (ctx.mode !== 'tui' || !ctx.hasUI))
          throw Error('Use ticket-work in interactive Pi.');
        const [repo, ...numbers] = args.trim().split(/\s+/);
        if (
          !repoName.test(repo) ||
          numbers.length < Number(work) ||
          numbers.length > Number(work) + 1 ||
          !numbers.every(positive)
        )
          throw Error(usage);
        // Only /ticket-work has an issue argument, so its board slot is one position later.
        const board = numbers[Number(work)];
        const config = { cwd: ctx.cwd, queue: { repo, board } };
        if (!work) {
          const { next, unresolved } = await read(config);
          ctx.ui.notify(
            next?.url ??
              (unresolved?.length
                ? 'Criterion review required; no assignable issue.'
                : 'No eligible issue.'),
            'info',
          );
          return;
        }
        const issue = numbers[0];
        const url = `https://github.com/${repo}/issues/${issue}`;
        if (!ctx.isIdle()) throw Error('Wait for the current turn to finish.');
        if ((await ctx.ui.confirm('Start work in this session?', url)) !== true)
          return;
        // Read after the dialog: neither a preview nor a stale confirmation is eligibility.
        const { next } = await read(config, { allowed: [issue] });
        if (
          next?.id !== issue ||
          !next.work?.length ||
          next.url.toLowerCase() !== url.toLowerCase()
        ) {
          throw Error(`Requested issue is not eligible: ${url}`);
        }
        // The user or another extension could have started a turn while we were waiting.
        if (!ctx.isIdle()) throw Error('Session became busy; retry when idle.');
        pi.sendUserMessage(
          `Work only on ${url} in this session. Remaining criteria only: ${JSON.stringify(next.work)}. Preserve all holds. Do not start another issue.`,
        );
      },
    });
  }
}
