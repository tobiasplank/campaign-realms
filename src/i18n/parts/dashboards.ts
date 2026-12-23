/** Loads the texts of the dashboards of members and campaigns (`dashboard`, `campaignDashboard`, `campaignWelcome`) before the importing module runs (../load.ts). */
import { loadPart } from '../load';

await loadPart('dashboards', { en: () => import('../en/dashboards'), de: () => import('../de/dashboards') });
