/** The filters of "Your content" (redesign): behind one button, with the number of entries they leave */
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import Dialog from '../base/Dialog';
import SegmentedControl from '../base/SegmentedControl';
import SelectField from '../base/SelectField';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/content';
import '../../i18n/parts/library';
import type { CatalogCollection, CatalogKind } from '../../lib/catalog/model';
import type { CatalogCampaign } from '../../lib/catalog/sync';
import { activeFilters, NO_FILTERS, type CatalogFilters, type SourceFilter } from '../../lib/catalog/view';
import { formatMessage } from '../../lib/ui/format';

interface Props {
  dictionary: TranslationDictionary;
  filters: CatalogFilters;
  onChange: (filters: CatalogFilters) => void;
  /** Kinds with entries on the open tab */
  kinds: readonly CatalogKind[];
  campaigns: readonly CatalogCampaign[];
  languages: readonly { value: string; label: string }[];
  collections: readonly CatalogCollection[];
  /** Entries that are left */
  count: number;
  onClose: () => void;
}

export default function CatalogFilter({ dictionary, filters, onChange, kinds, campaigns, languages, collections, count, onClose }: Props) {
  const t = dictionary.catalog;
  const set = (change: Partial<CatalogFilters>) => onChange({ ...filters, ...change });
  return (
    <Dialog
      open
      keepsInput
      size="sm"
      title={t.filter}
      description={t.pageTitle}
      closeLabel={dictionary.ui.close}
      onClose={onClose}
      footer={
        <div className="flex w-full flex-col items-center gap-1">
          {activeFilters(filters) > 0 && (
            <Button variant="ghost" onClick={() => onChange(NO_FILTERS)}>
              {t.filterReset}
            </Button>
          )}
          <Button variant="primary" className="w-full max-w-80" onClick={onClose}>
            {formatMessage(count === 1 ? t.filterShow.one : t.filterShow.several, { count })}
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        {(kinds.length > 1 || filters.kind !== 'all') && (
          <SelectField
            label={t.kindFilter}
            value={filters.kind}
            onChange={(value) => set({ kind: kinds.find((kind) => kind === value) ?? 'all' })}
            options={[{ value: 'all', label: t.allKinds }, ...kinds.map((kind) => ({ value: kind, label: kind === 'note' ? t.kinds.note : dictionary.contentManager.kinds[kind] }))]}
          />
        )}
        <SelectField label={t.campaignFilter} value={filters.campaign} onChange={(campaign) => set({ campaign })} options={[{ value: 'all', label: t.allCampaigns }, ...campaigns.map(({ id, title }) => ({ value: id, label: title }))]} />
        <div className="space-y-1.5">
          <p className="realm-field-label">{t.sourceFilter}</p>
          <SegmentedControl<SourceFilter>
            className="realm-segmented--filter"
            label={t.sourceFilter}
            value={filters.source}
            onChange={(source) => set({ source })}
            options={(['all', 'srd', 'own'] as const).map((value) => ({ value, label: t.sources[value] }))}
          />
        </div>
        <SelectField label={t.languageFilter} value={filters.language} onChange={(language) => set({ language })} options={[{ value: 'all', label: t.allLanguages }, ...languages]} />
        <SelectField label={t.collectionFilter} value={filters.collection} onChange={(collection) => set({ collection })} options={[{ value: 'all', label: t.allCollections }, ...collections.map(({ id, name }) => ({ value: id, label: name }))]} />
        <div className="realm-surface px-4 py-3">
          <Checkbox label={t.differsOnly} checked={filters.differsOnly} onChange={(differsOnly) => set({ differsOnly })} />
        </div>
      </div>
    </Dialog>
  );
}
