/** Loads the texts of a running pursuit and of grabbing (`chase`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('chase', { en: () => import('../en/chase'), de: () => import('../de/chase') });
