/** Loads the lines of a running fight in the campaign's streams (`fightLines`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('fightLines', { en: () => import('../en/fightLines'), de: () => import('../de/fightLines') });
