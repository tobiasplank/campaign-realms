/** Loads the texts of building characters (`characterWizard`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('characterWizard', { en: () => import('../en/characterWizard'), de: () => import('../de/characterWizard') });
