import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { registerTickets } from '../src/commands.mjs';

export default function tickets(pi: ExtensionAPI) {
  registerTickets(pi);
}
