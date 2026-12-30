/** Loads the search words of the character sheet (`sheetSearchWords`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('sheetSearchWords', { en: () => import('../en/sheetSearchWords'), de: () => import('../de/sheetSearchWords') });
