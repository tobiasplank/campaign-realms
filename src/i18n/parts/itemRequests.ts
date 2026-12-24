/** Loads the texts of requests for items (`itemRequests`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('itemRequests', { en: () => import('../en/itemRequests'), de: () => import('../de/itemRequests') });
