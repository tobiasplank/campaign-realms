/** Loads the texts of experience points and granted levels (`advancement`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('advancement', { en: () => import('../en/advancement'), de: () => import('../de/advancement') });
