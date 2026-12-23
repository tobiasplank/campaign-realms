/** Loads the texts of the campaign library and the catalog (`contentManager`, `contentFields`, `contentHistory`, `campaignContent`, `catalog`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('library', { en: () => import('../en/library'), de: () => import('../de/library') });
