/** Loads the texts of player management, parties and the distribution (`players`, `roster`, `takeover`, `advancement`, `distribution`, `distributionHistory`, `textBoard`, `partyStorage`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('players', { en: () => import('../en/players'), de: () => import('../de/players') });
