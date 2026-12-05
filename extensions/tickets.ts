import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { registerTickets } from '../src/commands.mjs';

/** Pi's package entry point. Keep this adapter thin so command logic can be tested without Pi. */
export default function tickets(pi: ExtensionAPI): void {
  registerTickets(pi);
}
