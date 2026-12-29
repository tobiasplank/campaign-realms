/** Loads the texts of the search on the character sheet (`sheetSearch`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('sheetSearch', { en: () => import('../en/sheetSearch'), de: () => import('../de/sheetSearch') });
