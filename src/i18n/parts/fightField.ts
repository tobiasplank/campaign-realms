/** Loads the texts of the fight's action panel (`fightField`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('fightField', { en: () => import('../en/fightField'), de: () => import('../de/fightField') });
