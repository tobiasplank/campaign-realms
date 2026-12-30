/** Loads the texts of the dialogs a wizard opens (`wizardDialogs`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('wizardDialogs', { en: () => import('../en/wizardDialogs'), de: () => import('../de/wizardDialogs') });
