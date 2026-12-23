/** Loads the texts of places and the calendar (`world`, `calendar`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('world', { en: () => import('../en/world'), de: () => import('../de/world') });
