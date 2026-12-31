/** The packets of planning entries edited together (phase R): Yjs updates and cursors, sealed and relayed as src/lib/realtime/live.ts says. */
import { liveChannel } from '../realtime/live';

export const planLive = liveChannel('plan-live:v1');
