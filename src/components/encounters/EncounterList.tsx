/**
 * Prepared encounters (encounter overhaul, phase E1): search, filters by
 * location (a place includes everything inside it), status (played or not)
 * and tags, and sorting by last change, name or last played. A fight that was
 * played stands among the ended ones, so here it shows only when asked for. Each fight is a
 * card (plan 20261221_plan_next_stage/02_interface_polish.md, phase 3) with
 * its strongest opponent, location and difficulty, with Start (asks
 * who is surprised), Edit and Delete.
 */
import { useEffect, useMemo, useState } from 'react';
import Button from '../base/Button';
import ActionMenu from '../base/ActionMenu';
import { useConfirmation } from '../base/ConfirmBar';
import SearchField from '../base/SearchField';
import SelectField from '../base/SelectField';
import AiTag from '../campaign/assistant/AiTag';
import type { Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/encounters';
import '../../i18n/parts/world';
import type { TranslationDictionary } from '../../i18n/en';
import { descendantIds, parseWorldRef, type WorldGraph } from '../../lib/world';
import { campCounts, type PreparedParticipant } from '../../lib/encounters/prepared';
import FightRow, { againstText, FIGHT_LIST } from './FightRow';
import Dialog from '../base/Dialog';
import type { PreparedFacts } from './usePreparedFacts';
import type { OpenEncounter } from '../../lib/encounters/sources';
import { formatMessage } from '../../lib/ui/format';
import { compareLabels } from '../../lib/ui/collate';
import FormerNote from '../campaign/former/FormerNote';
import { mayUse } from '../../lib/crypto/formerMembers';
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
  /** Picture of the strongest opponent and difficulty by encounter */
  facts: ReadonlyMap<string, PreparedFacts>;
  /** Encounter whose start dialog is open */
  starting: string | null;
  /** Encounter to bring into view once (a link from the planning module) */
  scrollTo: string | null;
  onScrolled: () => void;
  onEdit: (id: string) => void;
  onDelete: (id: string) => Promise<void>;
  /** Stores the encounter without its AI mark */
  onRemoveAi: (id: string) => Promise<void>;
  onStartOpen: (id: string) => void;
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
  const [filtering, setFiltering] = useState(false);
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

  const places = [{ value: '', label: l.anyPlace }, ...placeIds.map((id) => ({ value: id, label: placeTitle(id) })).sort((a, b) => compareLabels(a.label, b.label, props.lang))];
  const narrowed = (place ? 1 : 0) + (tag ? 1 : 0);
  return (
    <section className="space-y-3" aria-labelledby="prepared-fights">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 id="prepared-fights" className="realm-fight-heading realm-fight-heading--action">
          {t.prepared}
        </h2>
        {prepared.length > 1 && (
          <ActionMenu
            label={l.sort}
            trigger={{ icon: 'chevron-down', text: l.sorts[sort], className: 'realm-btn realm-btn--sm' }}
            items={(['changed', 'name', 'played'] as const).map((entry) => ({ id: entry, label: l.sorts[entry], selected: sort === entry, onSelect: () => setSort(entry) }))}
          />
        )}
      </div>

      {prepared.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <SearchField label={t.search} hideLabel value={query} onChange={setQuery} placeholder={l.searchPlaceholder} clearLabel={dictionary.ui.clearSearch} className="w-full sm:w-72" />
          <div className="flex flex-wrap" role="group" aria-label={l.status}>
            {(['open', 'played', 'all'] as const).map((entry) => (
              <button key={entry} type="button" className="realm-chip" aria-pressed={status === entry} onClick={() => setStatus(entry)}>
                {l.statuses[entry]}
              </button>
            ))}
          </div>
          {(places.length > 1 || tags.length > 0) && (
            <Button size="sm" icon="list" aria-haspopup="dialog" onClick={() => setFiltering(true)}>
              {narrowed > 0 ? formatMessage(l.filterCount, { count: narrowed }) : l.filter}
            </Button>
          )}
        </div>
      )}
      <Dialog
        open={filtering}
        keepsInput
        size="sm"
        title={l.filterTitle}
        closeLabel={dictionary.ui.close}
        onClose={() => setFiltering(false)}
        footer={
          <>
            {narrowed > 0 && (
              <Button onClick={() => { setPlace(''); setTag(''); }}>
                {l.reset}
              </Button>
            )}
            <Button variant="primary" onClick={() => setFiltering(false)}>
              {formatMessage(new Intl.PluralRules(props.lang).select(shown.length) === 'one' ? l.show.one : l.show.other, { count: shown.length })}
            </Button>
          </>
        }
      >
        <div className="space-y-5">
          {places.length > 1 && <SelectField<string> label={l.place} value={place} options={places} onChange={setPlace} />}
          {tags.length > 0 && (
            <div className="space-y-1" role="group" aria-label={l.tags}>
              <p className="text-sm font-bold">{l.tags}</p>
              <div className="flex flex-wrap gap-x-2">
                {tags.map((name) => (
                  <button key={name} type="button" className="realm-chip" aria-pressed={tag === name} onClick={() => setTag(tag === name ? '' : name)}>
                    {name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </Dialog>

      {prepared.length === 0 ? (
        <p className="text-sm text-fg-secondary">{t.noPrepared}</p>
      ) : shown.length === 0 ? (
        <p className="text-sm text-fg-secondary">
          {filtered ? l.noMatches : l.allPlayed}{' '}
          <button type="button" className="realm-details-link" onClick={filtered ? reset : () => setStatus('played')}>
            {filtered ? l.reset : l.showPlayed}
          </button>
        </p>
      ) : (
        <ul className={`${FIGHT_LIST} realm-fights--pairs`}>
          {shown.map((item) => {
            const { payload } = item;
            const location = payload.location ? parseWorldRef(payload.location) : null;
            const counts = campCounts(payload.participants, (id) => props.partyMembers(id).length);
            const facts = props.facts.get(item.id);
            return (
              <FightRow
                key={item.id}
                id={`prepared-${item.id}`}
                dictionary={dictionary}
                title={payload.name}
                facts={[payload.pursuit ? t.card.status.pursuit : againstText(counts.foe, false, dictionary), ...(location ? [placeTitle(location)] : [])]}
                meta={[
                  ...(facts?.difficulty ? [formatMessage(t.card.difficulty, { difficulty: t.loot.difficulties[facts.difficulty] })] : []),
                  ...(payload.playedAt ? [formatMessage(l.playedOn, { date: new Date(payload.playedAt).toLocaleDateString(props.lang) })] : []),
                ]}
                marks={<AiTag lang={props.lang} marked={payload.ai} onRemove={() => props.onRemoveAi(item.id)} />}
                image={facts?.image}
                onOpen={mayUse(item.handle) ? () => props.onStartOpen(item.id) : undefined}
                actions={
                  <ActionMenu
                    label={formatMessage(t.pause.menu, { title: payload.name })}
                    items={[
                      { id: 'start', label: t.start, icon: 'swords', disabled: !mayUse(item.handle), onSelect: () => props.onStartOpen(item.id) },
                      { id: 'edit', label: t.edit, icon: 'pencil', onSelect: () => props.onEdit(item.id) },
                      { id: 'delete', label: t.delete, icon: 'trash', tone: 'danger', onSelect: () => ask({ key: item.id, text: formatMessage(t.manage.deleteTitle, { title: payload.name }), label: t.delete, run: () => props.onDelete(item.id) }) },
                    ]}
                  />
                }
              >
                <FormerNote rows={[item.handle]} isDm />
                {bar(item.id)}
              </FightRow>
            );
          })}
        </ul>
      )}
    </section>
  );
}
