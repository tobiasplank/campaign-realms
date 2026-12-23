/** Loads the texts of items, their conditions, coins and trades (`itemConditions`, `currencies`, `trades`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('items', { en: () => import('../en/items'), de: () => import('../de/items') });
