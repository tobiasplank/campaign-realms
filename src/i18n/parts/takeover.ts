/** Loads the texts of the open points of a sheet (`takeover`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('takeover', { en: () => import('../en/takeover'), de: () => import('../de/takeover') });
