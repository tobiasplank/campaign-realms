/** Loads the texts of what every campaign page shows: cockpit, sessions, invites (`campaignSessions`, `cockpitChat`, `campaignStreams`, `rollStream`, `mentions`, `secretPassages`, `invites`, `parties`, `dmWorkspace`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('campaign', { en: () => import('../en/campaign'), de: () => import('../de/campaign') });
