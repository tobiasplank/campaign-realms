/** Loads the texts of the vault, its keys and their fingerprints (`identity`, `fingerprints`, `campaignKeys`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('identity', { en: () => import('../en/identity'), de: () => import('../de/identity') });
