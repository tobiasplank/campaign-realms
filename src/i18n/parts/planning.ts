/** Loads the texts of planning (`planning`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('planning', { en: () => import('../en/planning'), de: () => import('../de/planning') });
