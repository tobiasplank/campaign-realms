/** Loads the texts of the forms that change the world (`worldEdit`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('worldEdit', { en: () => import('../en/worldEdit'), de: () => import('../de/worldEdit') });
