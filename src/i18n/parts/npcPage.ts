/** Loads the texts of the page of an NPC (`npcPage`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('npcPage', { en: () => import('../en/npcPage'), de: () => import('../de/npcPage') });
