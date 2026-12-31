/**
 * What narrows the list of the campaign's library (redesign, plan
 * 20261230_plan_redesign_foundation.md, stage 10): the kinds of a group and
 * where entries come from. Beside the list where there is room, otherwise in
 * a window of its own.
 */
import Button from '../base/Button';
import ChoiceRows from '../base/ChoiceRows';
import Dialog from '../base/Dialog';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/library';
import type { LibraryKind, ResolvedSource } from '../../lib/campaignContent/resolve';
import { formatMessage } from '../../lib/ui/format';

export type SourceFilter = 'all' | ResolvedSource;
export type KindFilter = 'all' | LibraryKind;

const SOURCES = ['all', 'srd', 'campaign', 'variant'] as const satisfies readonly SourceFilter[];

interface LibraryFiltersProps {
  dictionary: TranslationDictionary;
  /** Kinds of the chosen group that have entries; a single one leaves nothing to choose */
  kinds: readonly LibraryKind[];
  kind: KindFilter;
  onKind: (kind: KindFilter) => void;
  source: SourceFilter;
  onSource: (source: SourceFilter) => void;
}

export default function LibraryFilters({ dictionary, kinds, kind, onKind, source, onSource }: LibraryFiltersProps) {
  const t = dictionary.contentManager;
  return (
    <div className="space-y-5">
      {kinds.length > 1 && (
        <ChoiceRows<KindFilter>
          label={t.kindFilter}
          value={kind}
          onChange={onKind}
          options={(['all', ...kinds] as const).map((value) => ({ value, label: value === 'all' ? t.allKinds : t.kinds[value] }))}
        />
      )}
      <ChoiceRows<SourceFilter>
        label={t.sourceFilter}
        value={source}
        onChange={onSource}
        options={SOURCES.map((value) => ({ value, label: t.sources[value], detail: value === 'all' ? undefined : t.sourceHints[value] }))}
      />
    </div>
  );
}

interface FilterDialogProps extends LibraryFiltersProps {
  count: number;
  onReset: () => void;
  onClose: () => void;
}

export function FilterDialog({ count, onReset, onClose, ...filters }: FilterDialogProps) {
  const { dictionary } = filters;
  const t = dictionary.contentManager;
  return (
    <Dialog open keepsInput size="sm" title={t.filterTitle} onClose={onClose} closeLabel={dictionary.ui.close}>
      <div className="space-y-5">
        <LibraryFilters {...filters} />
        <div className="flex flex-col items-center gap-1">
          <Button variant="primary" className="w-full max-w-80" onClick={onClose}>
            {count === 1 ? t.showOne : formatMessage(t.showCount, { count })}
          </Button>
          <Button onClick={onReset}>{t.resetFilters}</Button>
        </div>
      </div>
    </Dialog>
  );
}
