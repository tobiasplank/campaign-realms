/** Loads the texts of ammunition at a weapon (`ammunition`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('ammunition', { en: () => import('../en/ammunition'), de: () => import('../de/ammunition') });
