/** Loads the texts of the windows of a rest (`rest`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('rest', { en: () => import('../en/rest'), de: () => import('../de/rest') });
