/** Loads the texts of maps (`maps`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('maps', { en: () => import('../en/maps'), de: () => import('../de/maps') });
