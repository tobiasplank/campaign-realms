/** The packets of maps drawn together (plan 20261227_plan_map_drawing_together.md), sealed and relayed as src/lib/realtime/live.ts says. */
import { liveChannel } from '../../realtime/live';

export const mapLive = liveChannel('map-live:v1');
