/** Loads the texts of NPCs (`npcs`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('npcs', { en: () => import('../en/npcs'), de: () => import('../de/npcs') });
