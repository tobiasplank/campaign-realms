/** Loads the texts of figures on maps (`mapFigures`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('mapFigures', { en: () => import('../en/mapFigures'), de: () => import('../de/mapFigures') });
