/** Loads the texts of items, their conditions and coins (`itemConditions`, `currencies`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('items', { en: () => import('../en/items'), de: () => import('../de/items') });
