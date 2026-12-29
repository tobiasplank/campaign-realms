/** Loads the texts of the checkpoints of a character (`checkpoints`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('checkpoints', { en: () => import('../en/checkpoints'), de: () => import('../de/checkpoints') });
