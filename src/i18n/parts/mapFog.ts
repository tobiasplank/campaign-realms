/** Loads the texts of the fog on maps (`mapFog`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('mapFog', { en: () => import('../en/mapFog'), de: () => import('../de/mapFog') });
