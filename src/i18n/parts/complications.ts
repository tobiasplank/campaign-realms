/** Loads the texts of what gets in the way of a pursuit (`complications`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('complications', { en: () => import('../en/complications'), de: () => import('../de/complications') });
