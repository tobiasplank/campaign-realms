/** Loads the texts of what waits for the member on any campaign page (`asks`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('asks', { en: () => import('../en/asks'), de: () => import('../de/asks') });
