/** Loads the texts of who comes into a fight in a later round (`arrivals`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('arrivals', { en: () => import('../en/arrivals'), de: () => import('../de/arrivals') });
