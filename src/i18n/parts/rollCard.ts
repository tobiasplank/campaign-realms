/** Loads the texts of the card with the result of a roll (`rollCard`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('rollCard', { en: () => import('../en/rollCard'), de: () => import('../de/rollCard') });
