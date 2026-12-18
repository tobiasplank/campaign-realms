/**
 * Prepared encounters (encounter overhaul, phase E1): search, filters by
 * location (a place includes everything inside it), status (played or not)
 * and tags, and sorting by last change, name or last played. Each card
 * shows the location, the sides face to face and the tags, with Start
 * (surprise first), Edit and Delete.
 */
import { useMemo, useState } from 'react';
import Button from '../base/Button';
import ConfirmButton from '../base/ConfirmButton';
import Icon from '../base/Icon';
import SearchField from '../base/SearchField';
import SelectField from '../base/SelectField';
import { WorldBreadcrumb } from '../world/WorldPicker';
import AiTag from '../campaign/assistant/AiTag';
import type { Locale } from '../../i18n';
import type { TranslationDictionary } from '../../i18n/en';
import { descendantIds, parseWorldRef, type WorldGraph } from '../../lib/world';
import { campCounts, campOf, LOOT_MODES, type LootMode, type PreparedParticipant } from '../../lib/encounters/prepared';
import { HISTORY_KEEP, REACTION_SECONDS, type HistoryKeep, type ReactionSeconds } from '../../lib/encounters/settings';
import SegmentedControl from '../base/SegmentedControl';
import Toggle from '../base/Toggle';
import type { OpenEncounter } from '../../lib/encounters/sources';
import { formatMessage } from '../../lib/ui/format';
import type { Surprise } from './EncounterWizard';
import { compareLabels } from '../../lib/ui/collate';

type Status = 'all' | 'open' | 'played';
type Sort = 'changed' | 'name' | 'played';

interface EncounterListProps {
  dictionary: TranslationDictionary;
  lang: Locale;
  prepared: OpenEncounter[];
  graph: WorldGraph | null;
  nameOf: (participant: Pick<PreparedParticipant, 'source' | 'ref' | 'label'>) => string;
  partyMembers: (partyId: string) => string[];
  /** Encounter whose start form is open */
  starting: string | null;
  busy: boolean;
  /** A fight runs: nothing else starts until it ended (S1) */
  fightRunning: boolean;
  /** The campaign's loot mode for new encounters */
  lootMode: LootMode;
  onLootMode: (mode: LootMode) => void;
  /** Seconds players have to answer a reaction prompt (G5) */
  reactionSeconds: ReactionSeconds;
  onReactionSeconds: (seconds: ReactionSeconds) => void;
  history: HistoryKeep;
  onHistory: (keep: HistoryKeep) => void;
  /** Hidden DM rolls in a fight (S3); without `onHiddenRolls` (DM roles other than owners) read only */
  hiddenRolls: boolean;
  onHiddenRolls?: (on: boolean) => void;
  onQuick: () => void;
  onQuickPursuit: () => void;
  onNew: () => void;
  onEdit: (id: string) => void;
  onDelete: (id: string) => void;
  /** Stores the encounter without its AI mark */
  onRemoveAi: (id: string) => Promise<void>;
  onStartOpen: (id: string) => void;
  onStart: (item: OpenEncounter, surprised: Surprise) => void;
}

export default function EncounterList(props: EncounterListProps) {
  const { dictionary, prepared, graph, nameOf } = props;
  const t = dictionary.encounters;
  const l = t.list;
  const [query, setQuery] = useState('');
  const [place, setPlace] = useState('');
  const [status, setStatus] = useState<Status>('all');
  const [tag, setTag] = useState('');
  const [sort, setSort] = useState<Sort>('changed');
  const [surprise, setSurprise] = useState<Surprise>('none');

  const placeIds = useMemo(() => [...new Set(prepared.flatMap((item) => (item.payload.location ? [parseWorldRef(item.payload.location)] : [])).filter((id): id is string => id !== null))], [prepared]);
  const tags = useMemo(() => [...new Set(prepared.flatMap((item) => item.payload.tags ?? []))].sort((a, b) => compareLabels(a, b, props.lang)), [prepared, props.lang]);
  const placeTitle = (id: string) => graph?.byId.get(id)?.payload.title ?? dictionary.world.unknown;

  const shown = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    const inside = place && graph ? new Set([place, ...descendantIds(graph, place)]) : place ? new Set([place]) : null;
    const list = prepared.filter((item) => {
      const payload = item.payload;
      if (status === 'open' && payload.playedAt) return false;
      if (status === 'played' && !payload.playedAt) return false;
      if (tag && !(payload.tags ?? []).includes(tag)) return false;
      const location = payload.location ? parseWorldRef(payload.location) : null;
      if (inside && (!location || !inside.has(location))) return false;
      if (!needle) return true;
      const text = [payload.name, payload.description ?? '', ...(payload.tags ?? []), location ? placeTitle(location) : '', ...payload.participants.map(nameOf)].join(' ').toLocaleLowerCase();
      return text.includes(needle);
    });
    const byName = (a: OpenEncounter, b: OpenEncounter) => compareLabels(a.payload.name, b.payload.name, props.lang);
    if (sort === 'name') return list.sort(byName);
    if (sort === 'played') return list.sort((a, b) => (b.payload.playedAt ?? '').localeCompare(a.payload.playedAt ?? '') || byName(a, b));
    return list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the texts are fixed for the page
  }, [prepared, query, place, status, tag, sort, graph, nameOf]);

  const filtered = query.trim() !== '' || place !== '' || status !== 'all' || tag !== '';
  const reset = () => {
    setQuery('');
    setPlace('');
    setStatus('all');
    setTag('');
  };

  const sideLine = (participants: readonly PreparedParticipant[], camp: 'friend' | 'foe' | 'neutral') =>
    participants
      .filter((item) => campOf(item.side) === camp)
      .map((item) => (item.count > 1 ? `${item.count} × ${nameOf(item)}` : nameOf(item)))
      .join(', ');

  const surpriseOptions: { value: Surprise; label: string }[] = [
    { value: 'none', label: t.surpriseNone },
    { value: 'players', label: t.sides.players },
    { value: 'enemies', label: t.sides.enemies },
    { value: 'allies', label: t.sides.allies },
    { value: 'neutral', label: t.sides.neutral },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-serif text-xl font-bold text-heading">{t.prepared}</h2>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" icon="zap" disabled={props.fightRunning} onClick={props.onQuick}>
            {t.quickEncounter}
          </Button>
          <Button variant="secondary" size="sm" icon="footprints" disabled={props.fightRunning} onClick={props.onQuickPursuit}>
            {t.quickPursuit}
          </Button>
          <Button variant="primary" size="sm" icon="plus" onClick={props.onNew}>
            {t.newEncounter}
          </Button>
        </div>
      </div>

      {prepared.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
          <SearchField label={t.search} value={query} onChange={setQuery} placeholder={l.searchPlaceholder} clearLabel={dictionary.ui.clearSearch} className="lg:col-span-2" />
          <SelectField<string>
            label={l.place}
            value={place}
            options={[{ value: '', label: l.anyPlace }, ...placeIds.map((id) => ({ value: id, label: placeTitle(id) })).sort((a, b) => compareLabels(a.label, b.label, props.lang))]}
            onChange={setPlace}
          />
          <SelectField<Status>
            label={l.status}
            value={status}
            options={[
              { value: 'all', label: l.statuses.all },
              { value: 'open', label: l.statuses.open },
              { value: 'played', label: l.statuses.played },
            ]}
            onChange={setStatus}
          />
          <SelectField<Sort>
            label={l.sort}
            value={sort}
            options={[
              { value: 'changed', label: l.sorts.changed },
              { value: 'name', label: l.sorts.name },
              { value: 'played', label: l.sorts.played },
            ]}
            onChange={setSort}
          />
          {tags.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-5" role="group" aria-label={l.tags}>
              <Icon name="tags" className="text-fg-muted" />
              {tags.map((name) => (
                <button key={name} type="button" className="realm-filter-chip" aria-pressed={tag === name} onClick={() => setTag(tag === name ? '' : name)}>
                  {name}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {prepared.length === 0 ? (
        <p className="text-sm text-fg-muted">{t.noPrepared}</p>
      ) : shown.length === 0 ? (
        <p className="text-sm text-fg-muted">
          {l.noMatches}{' '}
          {filtered && (
            <button type="button" className="realm-details-link" onClick={reset}>
              {l.reset}
            </button>
          )}
        </p>
      ) : (
        <ul className="space-y-3">
          {shown.map((item) => {
            const payload = item.payload;
            const location = payload.location ? parseWorldRef(payload.location) : null;
            const counts = campCounts(payload.participants, (id) => props.partyMembers(id).length);
            const friends = sideLine(payload.participants, 'friend');
            const foes = sideLine(payload.participants, 'foe');
            const neutral = sideLine(payload.participants, 'neutral');
            return (
              <li key={item.id} id={`prepared-${item.id}`} className="space-y-3 rounded-lg border border-line-subtle bg-surface p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-serif text-lg font-semibold text-heading">{payload.name}</h3>
                      <AiTag lang={props.lang} marked={payload.ai} onRemove={() => props.onRemoveAi(item.id)} />
                    </div>
                    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-muted">
                      {location && (
                        <span className="inline-flex items-center gap-1">
                          <Icon name="map-pin" />
                          <WorldBreadcrumb graph={graph} id={location} labels={dictionary.world} />
                        </span>
                      )}
                      <span>{formatMessage(t.wizard.versus, { friends: counts.friend, foes: counts.foe })}</span>
                      {payload.playedAt && <span>{formatMessage(l.playedOn, { date: new Date(payload.playedAt).toLocaleDateString(props.lang) })}</span>}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="primary" icon="swords" onClick={() => {
                      setSurprise('none');
                      props.onStartOpen(item.id);
                    }}>
                      {t.start}
                    </Button>
                    <Button size="sm" variant="secondary" icon="pencil" onClick={() => props.onEdit(item.id)}>
                      {t.edit}
                    </Button>
                    <ConfirmButton size="sm" variant="ghost" icon="trash" confirmLabel={t.confirmDelete} onConfirm={() => props.onDelete(item.id)} ariaLabel={formatMessage(t.deleteNamed, { name: payload.name })}>
                      {t.delete}
                    </ConfirmButton>
                  </div>
                </div>
                {payload.description && <p className="line-clamp-2 whitespace-pre-line text-sm text-fg-secondary">{payload.description}</p>}
                <div className="grid gap-2 md:grid-cols-2">
                  <div className="realm-camp px-3 py-2" data-camp="friend">
                    <span className="block text-2xs font-semibold text-fg-muted">{t.wizard.ourSide}</span>
                    <span className="text-sm text-fg">{friends || t.wizard.nobody}</span>
                  </div>
                  <div className="realm-camp px-3 py-2" data-camp="foe">
                    <span className="block text-2xs font-semibold text-fg-muted">{t.wizard.opponents}</span>
                    <span className="text-sm text-fg">{foes || t.wizard.nobody}</span>
                  </div>
                  {neutral && (
                    <div className="realm-camp px-3 py-2 md:col-span-2" data-camp="neutral">
                      <span className="block text-2xs font-semibold text-fg-muted">{t.sides.neutral}</span>
                      <span className="text-sm text-fg">{neutral}</span>
                    </div>
                  )}
                </div>
                {(payload.tags ?? []).length > 0 && <p className="text-2xs text-fg-muted">{(payload.tags ?? []).join(' · ')}</p>}
                {props.starting === item.id && (
                  <div className="flex flex-wrap items-end gap-3 border-t border-line-subtle pt-3">
                    <SelectField<Surprise> label={t.surprise} value={surprise} options={surpriseOptions} onChange={setSurprise} hint={t.surpriseHint} className="max-w-xs" />
                    <Button variant="primary" icon="swords" busy={props.busy} disabled={props.fightRunning} onClick={() => props.onStart(item, surprise)}>
                      {t.startNow}
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <details className="rounded-lg border border-line-subtle bg-surface px-4 py-3">
        <summary className="cursor-pointer text-sm font-semibold text-fg">{t.settings.title}</summary>
        <div className="mt-3 space-y-2">
          <p className="text-sm font-semibold text-fg">{t.settings.lootMode}</p>
          <SegmentedControl options={LOOT_MODES.map((value) => ({ value, label: t.loot.modes[value] }))} value={props.lootMode} onChange={props.onLootMode} label={t.settings.lootMode} />
          <p className="text-xs text-fg-muted">{t.settings.lootModeHint}</p>
        </div>
        <div className="mt-4 space-y-2">
          <p className="text-sm font-semibold text-fg">{t.settings.reactionSeconds}</p>
          <SegmentedControl
            options={REACTION_SECONDS.map((value) => ({ value, label: value === 0 ? t.settings.reactionOff : formatMessage(t.settings.seconds, { count: value }) }))}
            value={props.reactionSeconds}
            onChange={props.onReactionSeconds}
            label={t.settings.reactionSeconds}
          />
          <p className="text-xs text-fg-muted">{t.settings.reactionHint}</p>
        </div>
        <div className="mt-4 space-y-2">
          <p className="text-sm font-semibold text-fg">{t.settings.history}</p>
          <SegmentedControl
            options={HISTORY_KEEP.map((value) => ({ value, label: value === 'all' ? t.settings.historyAll : value === 0 ? t.settings.historyNone : formatMessage(t.settings.historyLast, { count: value }) }))}
            value={props.history}
            onChange={props.onHistory}
            label={t.settings.history}
          />
          <p className="text-xs text-fg-muted">{t.settings.historyHint}</p>
        </div>
        <div className="mt-4">
          <Toggle checked={props.hiddenRolls} onChange={(on) => props.onHiddenRolls?.(on)} disabled={!props.onHiddenRolls} label={t.settings.hiddenRolls} description={t.settings.hiddenRollsHint} />
        </div>
      </details>
    </div>
  );
}
