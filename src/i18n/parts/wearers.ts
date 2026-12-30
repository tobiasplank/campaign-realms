/** Loads the texts of "Only for" and equipping (`wearers`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('wearers', { en: () => import('../en/wearers'), de: () => import('../de/wearers') });
