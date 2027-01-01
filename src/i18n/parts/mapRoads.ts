/** Loads the texts of travel roads and routes on maps (`mapRoads`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('mapRoads', { en: () => import('../en/mapRoads'), de: () => import('../de/mapRoads') });
