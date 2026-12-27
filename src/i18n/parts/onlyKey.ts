/** Loads the texts for a key only one member holds (`onlyKey`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('onlyKey', { en: () => import('../en/onlyKey'), de: () => import('../de/onlyKey') });
