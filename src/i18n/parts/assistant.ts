/** Loads the texts of the assistant and what it wrote (`assistant`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('assistant', { en: () => import('../en/assistant'), de: () => import('../de/assistant') });
