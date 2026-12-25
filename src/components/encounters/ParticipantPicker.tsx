/**
 * Adds participants to a prepared encounter (phase P5c): one tab per source,
 * a search and the first matches with an "Add" button. Characters, NPCs
 * and parties already in the encounter are left out.
 */
import { useMemo, useState } from 'react';
import Button from '../base/Button';
import SearchField from '../base/SearchField';
import SegmentedControl from '../base/SegmentedControl';
import type { TranslationDictionary } from '../../i18n/en';
import type { ParticipantSource } from '../../lib/encounters/prepared';
import { sourceKey, type SourceOption } from '../../lib/encounters/sources';
import { formatMessage } from '../../lib/ui/format';

const SHOWN = 30;

interface ParticipantPickerProps {
  t: TranslationDictionary['encounters'];
  ui: TranslationDictionary['ui'];
  /** "SRD 5.1" beside creatures of that edition */
  editionLabel: string;
  options: Record<ParticipantSource, SourceOption[]>;
  /** `source:ref` of single participants already added */
  taken: ReadonlySet<string>;
  /** Nobody can be added right now */
  locked?: boolean;
  onAdd: (option: SourceOption) => void;
}

export default function ParticipantPicker({ t, ui, editionLabel, options, taken, locked = false, onAdd }: ParticipantPickerProps) {
  const [source, setSource] = useState<ParticipantSource>('srd');
  const [query, setQuery] = useState('');
  const matches = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return options[source].filter((option) => !taken.has(sourceKey(option.source, option.ref)) && (!needle || option.name.toLocaleLowerCase().includes(needle)));
  }, [options, source, query, taken]);

  const tabs: { value: ParticipantSource; label: string }[] = [
    { value: 'srd', label: t.sources.srd },
    { value: 'creature', label: t.sources.creature },
    { value: 'npc', label: t.sources.npc },
    { value: 'pc', label: t.sources.pc },
    { value: 'party', label: t.sources.party },
  ];

  return (
    <div className="space-y-3 rounded-lg border border-line-subtle bg-surface-sunken p-3">
      <SegmentedControl options={tabs} value={source} onChange={(value) => setSource(value)} label={t.sourcesLabel} />
      <SearchField label={t.search} value={query} onChange={setQuery} placeholder={t.searchPlaceholder} clearLabel={ui.clearSearch} hideLabel />
      {matches.length === 0 ? (
        <p className="text-xs text-fg-muted">{options[source].length === 0 ? t.sourceEmpty[source] : t.noMatches}</p>
      ) : (
        <ul className="max-h-72 divide-y divide-line-subtle overflow-y-auto">
          {matches.slice(0, SHOWN).map((option) => (
            <li key={option.ref} className="flex items-center justify-between gap-3 py-1.5">
              <span className="min-w-0 truncate text-sm text-fg">
                {option.name}
                {option.detail && <span className="ml-2 text-2xs text-fg-muted">{formatMessage(t.challengeValue, { cr: option.detail })}</span>}
                {option.edition === '5.1' && <span className="ml-2 text-2xs text-fg-muted">{editionLabel}</span>}
              </span>
              <Button size="sm" variant="ghost" icon="plus" disabled={locked} onClick={() => onAdd(option)}>
                {t.add}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {matches.length > SHOWN && <p className="text-2xs text-fg-muted">{t.moreMatches}</p>}
    </div>
  );
}
