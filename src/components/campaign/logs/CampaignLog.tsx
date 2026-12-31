/**
 * Campaign log (plan 20261208_plan_campaign_logs_and_storage.md, phase L3).
 * Entries with severity, time, actor, character and the event, plus the
 * details the actor's client added (decrypted with the campaign key).
 * Filters by area, category, severity and player, sorts by date, severity or
 * category; phones keep all but the area in a window; DM roles choose from which severity they are notified.
 *
 * Character names come from the cards every member may open; details carry
 * the name at the time for characters that left.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import ChoiceRows from '../../base/ChoiceRows';
import Dialog from '../../base/Dialog';
import Icon, { type IconName } from '../../base/Icon';
import { PlaceholderRows } from '../../base/Placeholder';
import SelectField from '../../base/SelectField';
import IdentityGate from '../../identity/IdentityGate';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/identity';
import '../../../i18n/parts/logs';
import type { TranslationDictionary } from '../../../i18n/en';
import type { Identity } from '../../../lib/crypto/identity';
import {
  DEFAULT_LOG_FILTER,
  LOG_GROUPS,
  LOG_GROUP_IDS,
  LOG_NOTIFY_LEVELS,
  LOG_SEVERITIES,
  LOG_SORTS,
  loadLogPage,
  logFilterParams,
  logGroupOf,
  logReader,
  logText,
  setLogNotifyLevel,
  type LogCategory,
  type LogEntry,
  type LogFilter,
  type LogGroupId,
  type LogNotifyLevel,
} from '../../../lib/campaign/logs';
import { characterNames } from '../../../lib/campaign/characterCards';
import { useLogTitles } from './useLogTitles';
import { useCampaignKeys } from '../workspace/useCampaignKeys';
import { npcNames } from '../../../lib/npcs/client';
import type { CampaignCharacterRecord } from '../../../lib/characters/wire';
import type { CampaignPlayer } from '../../../lib/characters/server';
import { sheetHrefs } from '../../../lib/characters/paths';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import { playersUnread } from '../../../lib/campaign/playersUnread';
import { dayTime } from '../../../lib/ui/dayTime';
import { formatMessage } from '../../../lib/ui/format';
import { loadWikiTitles } from '../../../lib/wiki/titles';
import { codexPath } from '../../../lib/wiki/paths';
import { encountersPath } from '../../../lib/campaign/paths';
import { useEncounterTitles } from '../../encounters/useEncounterTitles';
import { questsPath } from '../../../lib/quests';
import { shopsPath } from '../../../lib/shops';
import { showToast } from '../../../lib/ui/toast';
import { canBringCharacters } from '../../../lib/rbac';
import '../../../styles/campaign.css';
import '../../../styles/party.css';

interface CampaignLogProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  campaignPublicId: string;
  /** Codex module on: wiki entries are named and linked */
  codex: boolean;
  /** Encounters module on: encounter entries link to the encounters page */
  encounters: boolean;
  isDm: boolean;
  members: CampaignPlayer[];
  records: CampaignCharacterRecord[];
  initialFilter: LogFilter;
}

const LIVE_TABLES = ['campaign_logs'] as const;

function LogView({ identity, dictionary, ...props }: CampaignLogProps & { identity: Identity; dictionary: TranslationDictionary }) {
  const t = dictionary.campaignLogs;
  const [filter, setFilter] = useState(props.initialFilter);
  const [entries, setEntries] = useState<LogEntry[] | null>(null);
  const [people, setPeople] = useState<Record<string, string>>({});
  const [hasMore, setHasMore] = useState(false);
  /** Where the next page starts; entries this page doesn't know are left out but counted */
  const [next, setNext] = useState(0);
  const [notifyLevel, setNotifyLevel] = useState<LogNotifyLevel>('error');
  const [failed, setFailed] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [open, setOpen] = useState<'filter' | 'notify' | null>(null);
  const { keys } = useCampaignKeys(props.campaignId, identity);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [titles, setTitles] = useState<Map<string, string> | null>(null);
  // Answers of an older filter are dropped
  const request = useRef(0);

  useEffect(() => {
    // Player characters and the NPCs the caller knows; hidden NPCs stay unnamed
    void Promise.all([
      characterNames(props.campaignId, props.records, identity),
      keys ? npcNames(props.campaignId, keys, identity).catch(() => new Map<string, string>()) : new Map<string, string>(),
    ])
      .then(([characters, npcs]) => setNames(new Map([...npcs, ...characters])))
      .catch((err) => console.warn('[logs] Opening character cards failed:', err));
  }, [props.campaignId, props.records, keys, identity]);

  // Wiki titles are opened once the log shows a wiki entry
  const needsTitles = props.codex && titles === null && (entries ?? []).some((entry) => entry.contentId !== null && entry.category === 'wiki');
  useEffect(() => {
    if (!needsTitles) return;
    loadWikiTitles(props.campaignId, identity)
      .then(setTitles)
      .catch((err) => {
        console.warn('[logs] Opening wiki titles failed:', err);
        setTitles(new Map());
      });
  }, [needsTitles, props.campaignId, identity]);

  const { questTitles, shopNames } = useLogTitles(props.campaignId, identity, entries);

  // Names that stayed closed for lack of a key open with the new one
  useEffect(() => {
    setTitles(null);
  }, [keys]);

  const encounterTitles = useEncounterTitles(props.campaignId, identity, (entries ?? []).some((entry) => entry.encounterId !== null));

  const load = useCallback(
    async (offset: number) => {
      const id = ++request.current;
      try {
        const page = await loadLogPage(props.campaignId, identity, filter, offset);
        if (id !== request.current) return;
        setEntries((current) => (offset === 0 ? page.entries : [...(current ?? []), ...page.entries]));
        setPeople((current) => ({ ...current, ...page.people }));
        setHasMore(page.hasMore);
        setNext(page.next);
        setNotifyLevel(page.notifyLevel);
        setFailed(false);
      } catch (err) {
        if (id !== request.current) return;
        console.error('[logs] Loading the log failed:', err);
        setFailed(true);
      }
    },
    [props.campaignId, identity, filter],
  );

  useEffect(() => {
    void load(0);
    // The address keeps the filter, so a reload or a shared link shows the same view
    const query = logFilterParams(filter).toString();
    window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
  }, [load, filter]);

  // New entries arrive live; the first pages are loaded again
  useRealtime(props.campaignId, LIVE_TABLES, () => void load(0));

  const loadMore = async () => {
    setLoadingMore(true);
    await load(next);
    setLoadingMore(false);
  };

  const changeNotify = async (level: LogNotifyLevel) => {
    const previous = notifyLevel;
    setNotifyLevel(level);
    try {
      await setLogNotifyLevel(props.campaignId, level);
      showToast(t.notifySaved);
    } catch (err) {
      console.error('[logs] Saving the notification level failed:', err);
      setNotifyLevel(previous);
      showToast(t.notifyFailed, 'danger');
    }
  };

  const players = props.members.filter((member) => canBringCharacters(member.role));
  const filtered = filter.severities.length > 0 || filter.categories.length > 0 || filter.player !== null;
  const group = logGroupOf(filter.categories);

  const reader = logReader(props.userId, props.isDm, props.records);
  const text = (entry: LogEntry) => logText(entry, t, { people, characters: names, wikiTitles: titles, questTitles, shopNames, encounterTitles }, reader);
  const sheets = sheetHrefs(props.records, props.userId, props.campaignPublicId);
  /** Where the entry leads: what it is about, as far as the reader can open it */
  const hrefOf = (entry: LogEntry): string | undefined => {
    if (entry.category === 'encounter' && props.encounters) return encountersPath(props.campaignPublicId);
    if (entry.category === 'quest' && entry.contentId && questTitles.has(entry.contentId)) return questsPath(props.campaignPublicId, entry.contentId);
    if (entry.category === 'shop' && entry.contentId && shopNames.has(entry.contentId)) return shopsPath(props.campaignPublicId, entry.contentId);
    if (entry.category === 'wiki' && entry.contentId && titles?.has(entry.contentId)) return codexPath(props.campaignPublicId, entry.contentId);
    return entry.characterId ? sheets.get(entry.characterId) : undefined;
  };

  const showGroup = (next: LogGroupId | null) => setFilter((current) => ({ ...current, categories: next ? [...LOG_GROUPS[next]] : [] }));
  const reset = () => setFilter((current) => ({ ...DEFAULT_LOG_FILTER, sort: current.sort }));
  const severity = filter.severities.length === 0 ? '' : filter.severities.length === 1 ? filter.severities[0] : SEVERE;
  const selects = (
    <>
      {props.isDm && players.length > 1 && (
        <SelectField
          label={t.playerLabel}
          value={filter.player ?? ''}
          options={[{ value: '', label: t.allPlayers }, ...players.map((member) => ({ value: member.id, label: member.name || t.someone }))]}
          onChange={(value) => setFilter((current) => ({ ...current, player: value || null }))}
        />
      )}
      {props.isDm && players.length === 0 && playersUnread() && <p className="text-2xs text-fg-secondary">{playersUnread()}</p>}
      <SelectField
        label={t.severityLabel}
        value={severity}
        options={[{ value: '', label: t.allSeverities }, { value: SEVERE, label: t.severeOnly }, ...LOG_SEVERITIES.map((value) => ({ value, label: t.severities[value] }))]}
        onChange={(value) => setFilter((current) => ({ ...current, severities: value === '' ? [] : value === SEVERE ? ['error', 'warning'] : [value] }))}
      />
    </>
  );
  const sort = (
    <SelectField label={t.sortLabel} value={filter.sort} options={LOG_SORTS.map((value) => ({ value, label: t.sorts[value] }))} onChange={(value) => setFilter((current) => ({ ...current, sort: value }))} />
  );
  // One part of a group alone; pressed again the whole group shows
  const parts = group !== null && group !== 'mixed' && LOG_GROUPS[group].length > 1 && (
    <div role="group" aria-label={t.categoryLabel} className="flex flex-wrap gap-x-2">
      {LOG_GROUPS[group].map((category) => {
        const alone = filter.categories.length < LOG_GROUPS[group].length && filter.categories.includes(category);
        return (
          <button key={category} type="button" className="realm-chip" aria-pressed={alone} onClick={() => setFilter((current) => ({ ...current, categories: alone ? [...LOG_GROUPS[group]] : [category] }))}>
            {t.categories[category]}
          </button>
        );
      })}
    </div>
  );
  const notice = (
    <button type="button" className="realm-log__notice" aria-haspopup="dialog" onClick={() => setOpen('notify')}>
      <Icon name="bell" />
      <span>
        {notifyLevel === 'none' ? (
          t.notifyOff
        ) : (
          <>
            {t.notifyNow} <strong>{t.notifyLevels[notifyLevel]}</strong>
          </>
        )}
      </span>
      <span className="font-semibold text-accent">{t.notifyChange}</span>
    </button>
  );

  return (
    <div className="realm-log">
      {props.isDm && (
        <div className="realm-module-top max-lg:hidden!">
          <div className="realm-picture-actions">{notice}</div>
        </div>
      )}
      <nav className="realm-log__side" aria-label={t.filtersLabel}>
        <ul className="realm-surface realm-list-rule">
          {[null, ...LOG_GROUP_IDS].map((id) => (
            <li key={id ?? 'all'}>
              <button type="button" className="realm-log__group" aria-pressed={group === id} onClick={() => showGroup(id)}>
                <span className={group === id ? 'realm-chosen' : undefined}>{id ? t.groups[id] : t.everything}</span>
              </button>
            </li>
          ))}
        </ul>
        {selects}
      </nav>

      <div className="realm-log__top">
        <SelectField
          className="min-w-0 flex-1 lg:hidden"
          label={t.show}
          value={group ?? ''}
          options={[{ value: '', label: t.everything }, ...LOG_GROUP_IDS.map((id) => ({ value: id, label: t.groups[id] })), ...(group === 'mixed' ? [{ value: 'mixed' as const, label: t.severalGroups }] : [])]}
          onChange={(value) => value !== 'mixed' && showGroup(value === '' ? null : value)}
        />
        <Button variant="ghost" className="lg:hidden!" aria-haspopup="dialog" onClick={() => setOpen('filter')}>
          {t.filter}
        </Button>
        <div className="realm-log__sort">{sort}</div>
      </div>

      <div className="realm-log__entries">
        {parts}
        {failed && <Alert tone="danger">{t.loadFailed}</Alert>}
        {entries === null && !failed && <PlaceholderRows count={6} />}
        {entries !== null && entries.length === 0 && (
          <div className="space-y-1">
            {filtered && <h2 className="font-serif text-2xl font-semibold">{t.emptyFilteredTitle}</h2>}
            <p className="text-fg-secondary">{filtered ? t.emptyFiltered : t.empty}</p>
            {filtered && (
              <Button variant="ghost" className="-ml-3" onClick={reset}>
                {t.resetFilter}
              </Button>
            )}
          </div>
        )}
        {entries !== null && entries.length > 0 && (
          <ol className="realm-surface realm-list-rule">
            {entries.map((entry) => (
              <LogRow key={entry.id} entry={entry} text={text(entry)} href={hrefOf(entry)} lang={props.lang} t={t} />
            ))}
          </ol>
        )}
        {hasMore && entries !== null && (
          <div className="flex justify-center">
            <Button variant="ghost" busy={loadingMore} onClick={() => void loadMore()}>
              {t.loadMore}
            </Button>
          </div>
        )}
      </div>

      <Dialog keepsInput open={open === 'filter'} size="sm" title={t.filter} onClose={() => setOpen(null)} closeLabel={t.close}>
        <div className="space-y-4 pb-3">
          {selects}
          {sort}
          {props.isDm && notice}
          <div className="flex flex-col items-center gap-1 pt-1">
            <Button variant="primary" className="w-full max-w-80" onClick={() => setOpen(null)}>
              {t.done}
            </Button>
            {filtered && (
              <Button variant="ghost" onClick={reset}>
                {t.resetFilter}
              </Button>
            )}
          </div>
        </div>
      </Dialog>
      <Dialog keepsInput open={open === 'notify'} size="sm" title={t.notifyLabel} onClose={() => setOpen(null)} closeLabel={t.close}>
        <div className="pb-3">
          <ChoiceRows label={t.notifyLabel} hideLabel value={notifyLevel} onChange={(level) => void changeNotify(level)} options={LOG_NOTIFY_LEVELS.map((level) => ({ value: level, label: t.notifyLevels[level] }))} />
        </div>
      </Dialog>
    </div>
  );
}

/** Errors and warnings together, the one choice of two priorities the select offers */
const SEVERE = 'severe';

const CATEGORY_ICONS: Record<LogCategory, IconName> = {
  character: 'user',
  approval: 'user-check',
  proposal: 'scroll-text',
  advancement: 'level-up',
  membership: 'users',
  party: 'flag',
  inventory: 'package',
  npc: 'user',
  wiki: 'book-open',
  encounter: 'area-encounters',
  journal: 'notebook',
  item: 'package',
  quest: 'area-quests',
  shop: 'store',
};

/** The words of the filter: the group an entry is found in */
const categoryText = (category: LogCategory, t: TranslationDictionary['campaignLogs']): string => {
  const group = logGroupOf([category]);
  return group === null || group === 'mixed' ? t.categories[category] : t.groups[group];
};

function LogRow({ entry, text, href, lang, t }: { entry: LogEntry; text: string; href: string | undefined; lang: string; t: TranslationDictionary['campaignLogs'] }) {
  const { details, severity } = entry;
  const icon = severity === 'error' ? 'alert-circle' : severity === 'warning' ? 'warning' : CATEGORY_ICONS[entry.category];
  return (
    <li className="realm-waiting" data-top={details ? 'true' : undefined}>
      <Icon name={icon} className={`shrink-0 text-xl ${severity === 'error' ? 'text-danger' : severity === 'warning' ? 'text-warning' : 'text-fg-secondary'}`} />
      <div className="min-w-0 flex-1">
        <p className="text-sm">
          {href ? (
            <a href={href} className="realm-log__open">
              {text}
            </a>
          ) : (
            text
          )}
        </p>
        <p className="text-2xs text-fg-secondary">
          {severity !== 'info' && <span className={severity === 'error' ? 'font-semibold text-danger' : 'font-semibold text-warning'}>{`${t.severities[severity]} `}</span>}
          <time dateTime={entry.createdAt}>{formatMessage(t.meta, { time: dayTime(lang, entry.createdAt), category: categoryText(entry.category, t) })}</time>
        </p>
        {details && (details.level || details.companions || details.changes || details.issues) && (
          <div className="space-y-1 pt-1 text-xs text-fg-secondary">
            {details.level && <p>{formatMessage(t.details.level, { from: details.level.from, to: details.level.to })}</p>}
            {details.companions && <p>{formatMessage(t.details.companions, { from: details.companions.from, to: details.companions.to })}</p>}
            {details.changes?.map((change) => (
              <p key={change.slot}>
                <span className="font-semibold text-fg">{change.slot}</span>
                {change.added.length > 0 && <span> {formatMessage(t.details.added, { names: change.added.join(', ') })}</span>}
                {change.removed.length > 0 && <span> {formatMessage(t.details.removed, { names: change.removed.join(', ') })}</span>}
              </p>
            ))}
            {details.issues && (
              <div className="text-danger">
                <p className="font-semibold">{t.details.issues}</p>
                <ul className="list-disc pl-5">
                  {details.issues.map((issue) => (
                    <li key={issue}>{issue}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
      {href && <Icon name="chevron-right" className="shrink-0" />}
    </li>
  );
}

export default function CampaignLog(props: CampaignLogProps) {
  const dictionary = getTranslations(props.lang);
  return (
    <IdentityGate userId={props.userId} labels={dictionary.identity}>
      {(identity) => <LogView {...props} identity={identity} dictionary={dictionary} />}
    </IdentityGate>
  );
}
