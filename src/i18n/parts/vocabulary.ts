/** Loads the texts of the terms of the rules and stat blocks (`vocabulary`, `statBlock`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('vocabulary', { en: () => import('../en/vocabulary'), de: () => import('../de/vocabulary') });
