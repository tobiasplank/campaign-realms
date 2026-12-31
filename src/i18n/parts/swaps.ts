/** Loads the texts of swapping picks (`swaps`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('swaps', { en: () => import('../en/swaps'), de: () => import('../de/swaps') });
