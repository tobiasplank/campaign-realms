/** Loads the texts of the load, the supplies and the packs on a sheet (`needs`, `packs`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('supplies', { en: () => import('../en/supplies'), de: () => import('../de/supplies') });
