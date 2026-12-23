/** Loads the texts of creating and setting up a campaign (`campaignWizard`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('campaignWizard', { en: () => import('../en/campaignWizard'), de: () => import('../de/campaignWizard') });
