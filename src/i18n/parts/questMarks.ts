/** Loads the texts for items that belong to a quest (`questMarks`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('questMarks', { en: () => import('../en/questMarks'), de: () => import('../de/questMarks') });
