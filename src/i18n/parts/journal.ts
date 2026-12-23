/** Loads the texts of the journal (`journal`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('journal', { en: () => import('../en/journal'), de: () => import('../de/journal') });
