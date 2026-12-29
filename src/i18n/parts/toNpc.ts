/** Loads the texts of making a character an NPC (`toNpc`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('toNpc', { en: () => import('../en/toNpc'), de: () => import('../de/toNpc') });
