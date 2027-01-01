/** Loads the texts about deleting an account and about what former members leave (`closing`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('closing', { en: () => import('../en/closing'), de: () => import('../de/closing') });
