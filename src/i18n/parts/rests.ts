/** Loads the texts of the group's rest (`rests`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('rests', { en: () => import('../en/rests'), de: () => import('../de/rests') });
