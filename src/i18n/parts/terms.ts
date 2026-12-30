/** Loads the texts that explain the words of a fight (`terms`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('terms', { en: () => import('../en/terms'), de: () => import('../de/terms') });
