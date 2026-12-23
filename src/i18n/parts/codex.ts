/** Loads the texts of the codex (`codex`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('codex', { en: () => import('../en/codex'), de: () => import('../de/codex') });
