/** Loads the texts of what every page shows: base components, reports, news and notifications (`ui`, `units`, `wizard`, `srdEntry`, `imageUpload`, `reports`, `whatsNew`, `notifications`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('base', { en: () => import('../en/base'), de: () => import('../de/base') });
