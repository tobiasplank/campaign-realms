/**
 * Prepared encounters (encounter overhaul, phase E1): search, filters by
 * location (a place includes everything inside it), status (played or not)
 * and tags, and sorting by last change, name or last played. A fight that was
 * played stands among the ended ones, so here it shows only when asked for. Each fight is a
 * card (plan 20261221_plan_next_stage/02_interface_polish.md, phase 3) with
 * its strongest opponent, location and difficulty, with Start (surprise
 * first), Edit and Delete.
 */
import { useEffect, useMemo, useState } from 'react';
import Button from '../base/Button';
import ActionMenu from '../base/ActionMenu';
import { useConfirmation } from '../base/ConfirmBar';
import Icon from '../base/Icon';
import SearchField from '../base/SearchField';
import SelectField from '../base/SelectField';
import WorldBreadcrumb from '../world/WorldBreadcrumb';
import AiTag from '../campaign/assistant/AiTag';
import type { Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/encounters';
import '../../i18n/parts/world';
import type { TranslationDictionary } from '../../i18n/en';
import { descendantIds, parseWorldRef, type WorldGraph } from '../../lib/world';
import { campCounts, type PreparedParticipant } from '../../lib/encounters/prepared';
import FightCard, { FightSides } from './FightCard';
import type { PreparedFacts } from './usePreparedFacts';
import type { CharacterPicture } from './useCharacterPortraits';
import type { OpenEncounter } from '../../lib/encounters/sources';
import { formatMessage } from '../../lib/ui/format';
import type { Surprise } from './EncounterWizard';
import { compareLabels } from '../../lib/ui/collate';
import '../../styles/play.css';
import '../../styles/fight.css';

type Status = 'all' | 'open' | 'played';
/** Which fights the list opens with */
const FIRST_STATUS: Status = 'open';
type Sort = 'changed' | 'name' | 'played';

interface EncounterListProps {
  dictionary: TranslationDictionary;
  lang: Locale;
  prepared: OpenEncounter[];
  graph: WorldGraph | null;
  nameOf: (participant: Pick<PreparedParticipant, 'source' | 'ref' | 'label'>) => string;
  partyMembers: (partyId: string) => string[];
  /** The player characters on our side, parties as their members */
  charactersOf: (participants: readonly PreparedParticipant[]) => { id: string; name: string }[];
  /** Picture of the strongest opponent and difficulty by encounter */
  facts: ReadonlyMap<string, PreparedFacts>;
  portraits: ReadonlyMap<string, CharacterPicture>;
  /** Encounter whose start form is open */
  starting: string | null;
  /** Encounter to bring into view once (a link from the planning module) */
  scrollTo: string | null;
  onScrolled: () => void;
  busy: boolean;
  /** A fight runs: nothing else starts until it ended (S1) */
  fightRunning: boolean;
  onQuick: () => void;
  onQuickPursuit: () => void;
  onNew: () => void;
  onEdit: (id: string) => void;
  onDelete: (id: string) => Promise<void>;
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
  const [status, setStatus] = useState<Status>(FIRST_STATUS);
  const [tag, setTag] = useState('');
  const [sort, setSort] = useState<Sort>('changed');
  const [surprise, setSurprise] = useState<Surprise>('none');
  const { ask, bar } = useConfirmation(dictionary.ui.cancel);
  const { scrollTo, onScrolled } = props;
  useEffect(() => {
    if (!scrollTo) return;
    const frame = requestAnimationFrame(() => {
      document.getElementById(`prepared-${scrollTo}`)?.scrollIntoView({ block: 'center' });
      onScrolled();
    });
    return () => cancelAnimationFrame(frame);
  }, [scrollTo, onScrolled]);

  const placeIds = useMemo(() => [...new Set(prepared.flatMap((item) => (item.payload.location ? [parseWorldRef(item.payload.location)] : [])).filter((id): id is string => id !== null))], [prepared]);
  const tags = useMemo(() => [...new Set(prepared.flatMap((item) => item.payload.tags ?? []))].sort((a, b) => compareLabels(a, b, props.lang)), [prepared, props.lang]);
  const placeTitle = (id: string) => graph?.byId.get(id)?.payload.title ?? dictionary.world.unknown;

  const shown = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    const inside = place && graph ? new Set([place, ...descendantIds(graph, place)]) : place ? new Set([place]) : null;
    const list = prepared.filter((item) => {
      const payload = item.payload;
      // One about to start stays in sight, also when it was played before
      if (status === 'open' && payload.playedAt && item.id !== props.starting) return false;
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
  }, [prepared, query, place, status, tag, sort, graph, nameOf, props.starting]);

  const filtered = query.trim() !== '' || place !== '' || status !== FIRST_STATUS || tag !== '';
  const reset = () => {
    setQuery('');
    setPlace('');
    setStatus(FIRST_STATUS);
    setTag('');
  };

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
          {filtered ? l.noMatches : l.allPlayed}{' '}
          <button type="button" className="realm-details-link" onClick={filtered ? reset : () => setStatus('played')}>
            {filtered ? l.reset : l.showPlayed}
          </button>
        </p>
      ) : (
        <ul className="realm-fight-grid">
          {shown.map((item) => {
            const payload = item.payload;
            const location = payload.location ? parseWorldRef(payload.location) : null;
            const counts = campCounts(payload.participants, (id) => props.partyMembers(id).length);
            const facts = props.facts.get(item.id);
            const party = props.charactersOf(payload.participants).map(({ id, name }) => ({ pid: id, name, kind: 'pc' as const, side: 'players' as const, characterId: id, health: 'unhurt' as const }));
            const starting = props.starting === item.id;
            const question = bar(item.id);
            return (
              <li key={item.id}>
                <FightCard
                  id={`prepared-${item.id}`}
                  dictionary={dictionary}
                  status={payload.playedAt ? 'played' : 'prepared'}
                  marks={<AiTag lang={props.lang} marked={payload.ai} onRemove={() => props.onRemoveAi(item.id)} />}
                  title={payload.name}
                  place={location && <WorldBreadcrumb graph={graph} id={location} labels={dictionary.world} />}
                  meta={[
                    ...(facts?.difficulty ? [formatMessage(t.card.difficulty, { difficulty: t.loot.difficulties[facts.difficulty] })] : []),
                    ...(payload.playedAt ? [formatMessage(l.playedOn, { date: new Date(payload.playedAt).toLocaleDateString(props.lang) })] : []),
                  ]}
                  image={facts?.image}
                  sides={<FightSides party={party} opponents={counts.foe} unknown={false} portraits={props.portraits} dictionary={dictionary} />}
                  actions={
                    <>
                      <Button
                        size="sm"
                        variant="primary"
                        icon="swords"
                        aria-expanded={starting}
                        onClick={() => {
                          setSurprise('none');
                          props.onStartOpen(item.id);
                        }}
                      >
                        {t.start}
                      </Button>
                      <Button size="sm" variant="secondary" icon="pencil" onClick={() => props.onEdit(item.id)}>
                        {t.edit}
                      </Button>
                      <ActionMenu
                        label={formatMessage(t.pause.menu, { title: payload.name })}
                        items={[{ id: 'delete', label: t.delete, icon: 'trash', tone: 'danger', onSelect: () => ask({ key: item.id, text: formatMessage(t.manage.deleteTitle, { title: payload.name }), label: t.delete, run: () => props.onDelete(item.id) }) }]}
                      />
                    </>
                  }
                >
                  {(starting || question) && (
                    <div className="space-y-3">
                      {starting && (
                        <div className="flex flex-wrap items-end gap-3 border-t border-line-subtle pt-3">
                          <SelectField<Surprise> label={t.surprise} value={surprise} options={surpriseOptions} onChange={setSurprise} hint={t.surpriseHint} className="max-w-xs" />
                          <Button variant="primary" icon="swords" busy={props.busy} disabled={props.fightRunning} onClick={() => props.onStart(item, surprise)}>
                            {t.startNow}
                          </Button>
                        </div>
                      )}
                      {question}
                    </div>
                  )}
                </FightCard>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
