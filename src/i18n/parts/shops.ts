/** Loads the texts of shops (`shops`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('shops', { en: () => import('../en/shops'), de: () => import('../de/shops') });
