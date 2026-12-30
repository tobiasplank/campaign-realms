/** Loads the texts of the dice stream of a campaign (`rollStream`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('rollStream', { en: () => import('../en/rollStream'), de: () => import('../de/rollStream') });
