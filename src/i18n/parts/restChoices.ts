/** Loads the texts of the choices after a rest (`restChoices`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('restChoices', { en: () => import('../en/restChoices'), de: () => import('../de/restChoices') });
