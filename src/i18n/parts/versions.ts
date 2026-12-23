/** Loads the texts of versions and release notes (`versions`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('versions', { en: () => import('../en/versions'), de: () => import('../de/versions') });
