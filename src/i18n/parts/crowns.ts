/** Loads the texts of the crown and the campaign roles (`crowns`, `roles`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('crowns', { en: () => import('../en/crowns'), de: () => import('../de/crowns') });
