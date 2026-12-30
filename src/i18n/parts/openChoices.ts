/** Loads the texts of choices nobody has made yet (`openChoices`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('openChoices', { en: () => import('../en/openChoices'), de: () => import('../de/openChoices') });
