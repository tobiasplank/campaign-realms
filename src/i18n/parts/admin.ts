/** Loads the texts of the platform administration (`admin`, `adminSrd`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('admin', { en: () => import('../en/admin'), de: () => import('../de/admin') });
