/** Loads the texts of the notice that a campaign key is missing (`keyNotice`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('keyNotice', { en: () => import('../en/keyNotice'), de: () => import('../de/keyNotice') });
