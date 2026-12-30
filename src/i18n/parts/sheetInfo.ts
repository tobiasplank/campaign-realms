/** Loads the texts of what the values and parts of a character sheet mean (`sheetInfo`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('sheetInfo', { en: () => import('../en/sheetInfo'), de: () => import('../de/sheetInfo') });
