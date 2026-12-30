/** Loads the texts of the mark on what the assistant worked on (`aiMark`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('aiMark', { en: () => import('../en/aiMark'), de: () => import('../de/aiMark') });
