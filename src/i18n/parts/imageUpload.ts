/** Loads the texts of choosing and cutting a picture (`imageUpload`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('imageUpload', { en: () => import('../en/imageUpload'), de: () => import('../de/imageUpload') });
