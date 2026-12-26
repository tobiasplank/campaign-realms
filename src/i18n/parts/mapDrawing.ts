/** Loads the texts of the editor of drawn maps (`mapDrawing`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('mapDrawing', { en: () => import('../en/mapDrawing'), de: () => import('../de/mapDrawing') });
