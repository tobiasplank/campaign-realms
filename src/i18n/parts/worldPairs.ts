/** Loads the texts of entries and their articles (`worldPairs`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('worldPairs', { en: () => import('../en/worldPairs'), de: () => import('../de/worldPairs') });
