/** Loads the texts of quests (`quests`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('quests', { en: () => import('../en/quests'), de: () => import('../de/quests') });
