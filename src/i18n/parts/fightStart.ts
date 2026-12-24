/** Loads the texts of the initiative window and the start of a pursuit (`fightStart`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('fightStart', { en: () => import('../en/fightStart'), de: () => import('../de/fightStart') });
