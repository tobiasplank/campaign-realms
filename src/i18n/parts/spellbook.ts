/** Loads the texts of the spells tab and casting (`spellbook`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('spellbook', { en: () => import('../en/spellbook'), de: () => import('../de/spellbook') });
