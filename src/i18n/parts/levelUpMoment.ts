/** Loads the texts of the dialog that celebrates a new level (`levelUpMoment`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('levelUpMoment', { en: () => import('../en/levelUpMoment'), de: () => import('../de/levelUpMoment') });
