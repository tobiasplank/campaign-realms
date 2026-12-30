/** Loads the texts of the long explanations of the values on a character sheet (`valueInfo`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('valueInfo', { en: () => import('../en/valueInfo'), de: () => import('../de/valueInfo') });
