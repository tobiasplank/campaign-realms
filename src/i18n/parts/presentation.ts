/** Loads the texts of the table and the pictures of scenes (`presentation`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('presentation', { en: () => import('../en/presentation'), de: () => import('../de/presentation') });
