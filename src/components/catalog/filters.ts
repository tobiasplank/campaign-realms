/** What narrows the member's own content besides its area and the search (CatalogFilters.tsx) */
import type { CatalogKind } from '../../lib/catalog/model';

export interface CatalogFilterValues {
  kind: CatalogKind | 'all';
  /** Campaign id */
  campaign: string;
  source: 'all' | 'srd' | 'own';
  language: string;
  /** Collection id */
  collection: string;
  /** Only entries whose versions differ */
  differsOnly: boolean;
}

export const NO_FILTERS: CatalogFilterValues = { kind: 'all', campaign: 'all', source: 'all', language: 'all', collection: 'all', differsOnly: false };
