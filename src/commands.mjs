import { pick } from './picker.mjs';

const repoName = /^[a-z\d][a-z\d-]*\/(?!\.{1,2}$)[\w.-]+$/i;
const positive = s => /^[1-9]\d*$/.test(s) && Number.isSafeInteger(Number(s));

export function registerTickets(pi, read = pick) {
  for (const work of [false, true]) {
    const name = work ? 'ticket-work' : 'ticket-next';
    const usage = `/${name} OWNER/REPO${work ? ' ISSUE' : ''} [BOARD]`;
    pi.registerCommand(name, {
      description: usage,
      async handler(args, ctx) {
        if (work && (ctx.mode !== 'tui' || !ctx.hasUI)) throw Error('Use ticket-work in interactive Pi.');
        const [repo, ...numbers] = args.trim().split(/\s+/);
        if (!repoName.test(repo) || numbers.length < Number(work) ||
            numbers.length > Number(work) + 1 || !numbers.every(positive)) throw Error(usage);
        const board = numbers[Number(work)];
        const config = { cwd: ctx.cwd, queue: { repo, board } };
        if (!work) {
          const { next } = await read(config);
          ctx.ui.notify(next?.url ?? 'No eligible issue.', 'info');
          return;
        }
        const issue = numbers[0];
        const url = `https://github.com/${repo}/issues/${issue}`;
        if (!ctx.isIdle()) throw Error('Wait for the current turn to finish.');
        if (await ctx.ui.confirm('Start work in this session?', url) !== true) return;
        // Read after the dialog: neither a preview nor a stale confirmation is eligibility.
        const { next } = await read(config, { allowed: [issue] });
        if (next?.id !== issue || next.url.toLowerCase() !== url.toLowerCase()) {
          throw Error(`Requested issue is not eligible: ${url}`);
        }
        if (!ctx.isIdle()) throw Error('Session became busy; retry when idle.');
        pi.sendUserMessage(`Work only on ${url} in this session. Do not start another issue.`);
      },
    });
  }
}
