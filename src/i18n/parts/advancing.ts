/** Loads the texts of conforming and advancing characters, premade characters (`conform`, `levelUp`, `premade`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('advancing', { en: () => import('../en/advancing'), de: () => import('../de/advancing') });
