/** Loads the texts of what a DM role changed on a player's character (`characterEdits`, `proposals`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('characterEdits', { en: () => import('../en/characterEdits'), de: () => import('../de/characterEdits') });
