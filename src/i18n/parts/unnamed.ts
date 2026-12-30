/** Loads the texts of deciding about an unnamed character (`unnamed`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('unnamed', { en: () => import('../en/unnamed'), de: () => import('../de/unnamed') });
