/** Loads the texts of documents (`documents`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('documents', { en: () => import('../en/documents'), de: () => import('../de/documents') });
