/** Loads the texts of the account settings (`settings`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('settings', { en: () => import('../en/settings'), de: () => import('../de/settings') });
