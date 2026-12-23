/** Loads the texts of character sheets and their rules (`characters`, `rules`, `proposals`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('characters', { en: () => import('../en/characters'), de: () => import('../de/characters') });
