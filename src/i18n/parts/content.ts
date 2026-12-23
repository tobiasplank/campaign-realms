/** Loads the texts of the content wizard and its vocabulary (`contentWizard`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('content', { en: () => import('../en/content'), de: () => import('../de/content') });
