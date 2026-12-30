/** Loads the texts of asking characters for a roll (`askRolls`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('askRolls', { en: () => import('../en/askRolls'), de: () => import('../de/askRolls') });
