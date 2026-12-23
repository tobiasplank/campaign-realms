/**
 * Participants of an encounter (wizard step 2): a search over every source
 * with category chips (monsters, campaign creatures, NPCs, characters,
 * parties), rows that open their details as a whole and an "Add" button,
 * and the chosen participants face to face: our side, opponents and the
 * neutral rest. Characters, NPCs and parties take part once.
 */
import { useMemo, useState, type ReactNode } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import DetailDrawer from '../base/DetailDrawer';
import Icon, { type IconName } from '../base/Icon';
import NumberStepper from '../base/NumberStepper';
import SearchField from '../base/SearchField';
import SelectField from '../base/SelectField';
import { InfoMarker } from '../character/sheet/InfoDot';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/encounters';
import {
  campOf,
  defaultSide,
  ENCOUNTER_PARTICIPANTS_MAX,
  ENCOUNTER_SIDES,
  isCountable,
  PARTICIPANT_COUNT_MAX,
  PARTICIPANT_SOURCES,
  participantKey,
  type Camp,
  type EncounterSide,
  type ParticipantSource,
  type PreparedParticipant,
} from '../../lib/encounters/prepared';
import { sourceKey, type SourceOption } from '../../lib/encounters/sources';
import { formatMessage } from '../../lib/ui/format';
import '../../styles/play.css';
import '../../styles/fight.css';

const SHOWN = 40;

export const SOURCE_ICONS: Record<ParticipantSource, IconName> = {
  srd: 'skull',
  creature: 'paw-print',
  npc: 'user',
  pc: 'shield',
  party: 'users',
};

type Filter = 'all' | ParticipantSource;

interface ParticipantBoardProps {
  dictionary: TranslationDictionary;
  options: Record<ParticipantSource, SourceOption[]>;
  participants: PreparedParticipant[];
  onChange: (next: PreparedParticipant[]) => void;
  nameOf: (participant: Pick<PreparedParticipant, 'source' | 'ref' | 'label'>) => string;
  partyMembers: (partyId: string) => string[];
  details: (option: Pick<SourceOption, 'source' | 'ref' | 'name'>) => ReactNode;
}

export default function ParticipantBoard({ dictionary, options, participants, onChange, nameOf, partyMembers, details }: ParticipantBoardProps) {
  const t = dictionary.encounters;
  const w = t.wizard;
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Pick<SourceOption, 'source' | 'ref' | 'name'> | null>(null);
  const full = participants.length >= ENCOUNTER_PARTICIPANTS_MAX;

  const taken = useMemo(() => new Set(participants.filter((item) => !isCountable(item.source)).map((item) => sourceKey(item.source, item.ref))), [participants]);
  const matches = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    const sources = filter === 'all' ? PARTICIPANT_SOURCES : [filter];
    return sources
      .flatMap((source) => options[source])
      .filter((option) => !taken.has(sourceKey(option.source, option.ref)) && (!needle || option.name.toLocaleLowerCase().includes(needle)));
  }, [options, filter, query, taken]);

  const add = (option: SourceOption) => {
    if (full) return;
    // A second pick of the same monster raises its count
    const same = isCountable(option.source) ? participants.find((item) => item.source === option.source && item.ref === option.ref && !item.label) : undefined;
    if (same) onChange(participants.map((item) => (item === same ? { ...item, count: Math.min(PARTICIPANT_COUNT_MAX, item.count + 1) } : item)));
    else onChange([...participants, { key: participantKey(), source: option.source, ref: option.ref, count: 1, side: defaultSide(option.source) }]);
  };
  const update = (key: string, change: Partial<PreparedParticipant>) => onChange(participants.map((item) => (item.key === key ? { ...item, ...change } : item)));
  const remove = (key: string) => onChange(participants.filter((item) => item.key !== key));

  const filters: { value: Filter; label: string }[] = [{ value: 'all', label: w.allSources }, ...PARTICIPANT_SOURCES.map((source) => ({ value: source, label: t.sources[source] }))];
  const sideOptions = ENCOUNTER_SIDES.map((side) => ({ value: side, label: t.sides[side] }));
  const camps: { camp: Camp; title: string; hint: string }[] = [
    { camp: 'friend', title: w.ourSide, hint: w.ourSideHint },
    { camp: 'foe', title: w.opponents, hint: w.opponentsHint },
    { camp: 'neutral', title: t.sides.neutral, hint: w.neutralHint },
  ];

  return (
    <div className="space-y-6">
      <section className="space-y-3" aria-labelledby="participant-search">
        <h2 id="participant-search" className="font-serif font-bold text-heading">
          {w.addParticipants}
        </h2>
        <div className="flex flex-wrap gap-2" role="group" aria-label={t.sourcesLabel}>
          {filters.map((option) => (
            <button key={option.value} type="button" className="realm-filter-chip" aria-pressed={filter === option.value} onClick={() => setFilter(option.value)}>
              {option.label}
            </button>
          ))}
        </div>
        <SearchField label={t.search} value={query} onChange={setQuery} placeholder={t.searchPlaceholder} clearLabel={dictionary.ui.clearSearch} hideLabel />
        {full && <Alert tone="info">{t.participantsFull}</Alert>}
        {matches.length === 0 ? (
          <p className="text-xs text-fg-muted">{filter !== 'all' && options[filter].length === 0 ? t.sourceEmpty[filter] : t.noMatches}</p>
        ) : (
          <ul className="grid max-h-96 gap-2 overflow-y-auto pr-1 md:grid-cols-2">
            {matches.slice(0, SHOWN).map((option) => (
              <li key={sourceKey(option.source, option.ref)} className="realm-tile realm-cover relative flex items-center gap-3 px-3 py-2" data-source={option.source}>
                <Icon name={SOURCE_ICONS[option.source]} className="shrink-0 text-fg-muted" />
                <button type="button" className="realm-cover__open min-w-0 flex-1 text-left" onClick={() => setOpen(option)} aria-label={formatMessage(w.showDetails, { name: option.name })}>
                  <span className="block truncate text-sm font-semibold text-fg">{option.name}</span>
                  <span className="block truncate text-2xs text-fg-muted">
                    {option.edition === '5.1' ? dictionary.srdEntry.edition51 : t.sourceNames[option.source]}
                    {option.detail && ` · ${formatMessage(t.challengeValue, { cr: option.detail })}`}
                  </span>
                </button>
                <span className="realm-cover__keep flex items-center gap-2">
                  <InfoMarker className="realm-info-dot--slide" />
                  <Button size="sm" variant="secondary" icon="plus" disabled={full} onClick={() => add(option)} aria-label={formatMessage(w.addNamed, { name: option.name })} title={formatMessage(w.addNamed, { name: option.name })} />
                </span>
              </li>
            ))}
          </ul>
        )}
        {matches.length > SHOWN && <p className="text-2xs text-fg-muted">{t.moreMatches}</p>}
      </section>

      <section className="space-y-3" aria-labelledby="participant-sides">
        <h2 id="participant-sides" className="font-serif font-bold text-heading">
          {t.participants}
        </h2>
        <div className="grid gap-3 lg:grid-cols-2">
          {camps.map(({ camp, title, hint }) => {
            const items = participants.filter((item) => campOf(item.side) === camp);
            if (camp === 'neutral' && items.length === 0) return null;
            return (
              <div key={camp} className={`realm-camp space-y-3 p-3 ${camp === 'neutral' ? 'lg:col-span-2' : ''}`} data-camp={camp}>
                <div>
                  <h3 className="font-semibold text-heading">{title}</h3>
                  <p className="text-2xs text-fg-muted">{hint}</p>
                </div>
                {items.length === 0 ? (
                  <p className="text-xs text-fg-muted">{w.nobody}</p>
                ) : (
                  <ul className="space-y-2">
                    {items.map((item) => {
                      const name = nameOf(item);
                      const members = item.source === 'party' ? partyMembers(item.ref) : [];
                      return (
                        <li key={item.key} className="realm-tile space-y-2 px-3 py-2">
                          <div className="flex items-start gap-2">
                            <Icon name={SOURCE_ICONS[item.source]} className="mt-0.5 shrink-0 text-fg-muted" />
                            <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setOpen({ source: item.source, ref: item.ref, name })}>
                              <span className="block truncate text-sm font-semibold text-fg hover:text-accent">{name}</span>
                              <span className="block text-2xs text-fg-muted">
                                {t.sourceNames[item.source]}
                                {item.source === 'party' && ` · ${members.join(', ') || w.noMembers}`}
                              </span>
                            </button>
                            <Button size="sm" variant="ghost" icon="trash" onClick={() => remove(item.key)} aria-label={formatMessage(w.removeNamed, { name })} />
                          </div>
                          <div className="flex flex-wrap items-end gap-3">
                            {isCountable(item.source) && (
                              <NumberStepper
                                value={item.count}
                                min={1}
                                max={PARTICIPANT_COUNT_MAX}
                                onChange={(count) => update(item.key, { count })}
                                label={t.count}
                                decreaseLabel={t.countLess}
                                increaseLabel={t.countMore}
                                format={(value) => `× ${value}`}
                              />
                            )}
                            <SelectField<EncounterSide> label={t.side} value={item.side} options={sideOptions} onChange={(side) => update(item.key, { side })} className="w-40" />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <DetailDrawer open={open !== null} title={open?.name ?? ''} onClose={() => setOpen(null)} closeLabel={dictionary.ui.close}>
        {open && details(open)}
      </DetailDrawer>
    </div>
  );
}
