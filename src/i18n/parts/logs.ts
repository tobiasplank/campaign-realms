/** Loads the texts of the campaign log (`campaignLogs`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('logs', { en: () => import('../en/logs'), de: () => import('../de/logs') });
