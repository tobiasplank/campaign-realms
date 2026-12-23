/** Loads the texts of encounters and the running fight (`encounters`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('encounters', { en: () => import('../en/encounters'), de: () => import('../de/encounters') });
