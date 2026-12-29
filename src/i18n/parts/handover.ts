/** Loads the texts of the dialog that hands a character over (`handover`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('handover', { en: () => import('../en/handover'), de: () => import('../de/handover') });
