/** Loads the texts of gifts and trades between characters (`trades`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('trades', { en: () => import('../en/trades'), de: () => import('../de/trades') });
