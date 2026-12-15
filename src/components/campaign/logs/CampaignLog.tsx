/**
 * Campaign log (plan 20261208_plan_campaign_logs_and_storage.md, phase L3).
 * Entries with severity, time, actor, character and the event, plus the
 * details the actor's client added (decrypted with the campaign key).
 * Filters by severity, category and player, sorts by date, severity or
 * category; DM roles choose from which severity they are notified.
 *
 * Character names come from the cards every member may open; details carry
 * the name at the time for characters that left.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Checkbox from '../../base/Checkbox';
import Icon, { type IconName } from '../../base/Icon';
import SegmentedControl from '../../base/SegmentedControl';
import SelectField from '../../base/SelectField';
import IdentityGate from '../../identity/IdentityGate';
import { getTranslations, type Locale } from '../../../i18n';
import type { TranslationDictionary } from '../../../i18n/en';
import type { Identity } from '../../../lib/crypto/identity';
import {
  LOG_CATEGORIES,
  LOG_NOTIFY_LEVELS,
  LOG_SEVERITIES,
  LOG_SORTS,
  loadLogPage,
  logFilterParams,
  LOG_PAGE_SIZE,
  setLogNotifyLevel,
  type LogEntry,
  type LogFilter,
  type LogNotifyLevel,
  type LogSeverity,
} from '../../../lib/campaign/logs';
import { characterNames } from '../../../lib/campaign/characterCards';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import { npcNames } from '../../../lib/npcs/client';
import type { CampaignCharacterRecord } from '../../../lib/characters/wire';
import type { CampaignPlayer } from '../../../lib/characters/server';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import { formatMessage } from '../../../lib/ui/format';
import { codexPath, loadWikiTitles } from '../../../lib/wiki/titles';
import { encountersPath } from '../../../lib/encounters/titles';
import { useEncounterTitles } from '../../encounters/useEncounterTitles';
import { loadQuestTitles, questsPath } from '../../../lib/quests';
import { loadShopNames, shopsPath } from '../../../lib/shops';
import { showToast } from '../../../lib/ui/toast';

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

const SEVERITY_STYLE: Record<LogSeverity, { icon: IconName; text: string; border: string }> = {
  error: { icon: 'alert-circle', text: 'text-danger', border: 'border-danger-line' },
  warning: { icon: 'warning', text: 'text-warning', border: 'border-warning-line' },
  info: { icon: 'info', text: 'text-fg-muted', border: 'border-line-subtle' },
};

const LIVE_TABLES = ['campaign_logs'] as const;

function toggle<T>(list: readonly T[], value: T, on: boolean): T[] {
  return on ? [...list, value] : list.filter((item) => item !== value);
}

function LogView({ identity, dictionary, ...props }: CampaignLogProps & { identity: Identity; dictionary: TranslationDictionary }) {
  const t = dictionary.campaignLogs;
  const [filter, setFilter] = useState(props.initialFilter);
  const [entries, setEntries] = useState<LogEntry[] | null>(null);
  const [people, setPeople] = useState<Record<string, string>>({});
  const [hasMore, setHasMore] = useState(false);
  const [notifyLevel, setNotifyLevel] = useState<LogNotifyLevel>('error');
  const [failed, setFailed] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [titles, setTitles] = useState<Map<string, string> | null>(null);
  // Answers of an older filter are dropped
  const request = useRef(0);

  useEffect(() => {
    // Player characters and the NPCs the caller knows; hidden NPCs stay unnamed
    void Promise.all([
      characterNames(props.campaignId, props.records, identity),
      ensureCampaignKeys(props.campaignId, identity).then((keys) => npcNames(props.campaignId, keys, identity)).catch(() => new Map<string, string>()),
    ])
      .then(([characters, npcs]) => setNames(new Map([...npcs, ...characters])))
      .catch((err) => console.warn('[logs] Opening character cards failed:', err));
  }, [props.campaignId, props.records, identity]);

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

  // Quest titles, once the log shows a quest entry
  const [questTitles, setQuestTitles] = useState<Map<string, string> | null>(null);
  const needsQuestTitles = questTitles === null && (entries ?? []).some((entry) => entry.contentId !== null && entry.category === 'quest');
  useEffect(() => {
    if (!needsQuestTitles) return;
    loadQuestTitles(props.campaignId, identity)
      .then(setQuestTitles)
      .catch((err) => {
        console.warn('[logs] Opening quest titles failed:', err);
        setQuestTitles(new Map());
      });
  }, [needsQuestTitles, props.campaignId, identity]);

  // Shop names, once the log shows a shop entry
  const [shopNames, setShopNames] = useState<Map<string, string> | null>(null);
  const needsShopNames = shopNames === null && (entries ?? []).some((entry) => entry.contentId !== null && entry.category === 'shop');
  useEffect(() => {
    if (!needsShopNames) return;
    loadShopNames(props.campaignId, identity)
      .then(setShopNames)
      .catch((err) => {
        console.warn('[logs] Opening shop names failed:', err);
        setShopNames(new Map());
      });
  }, [needsShopNames, props.campaignId, identity]);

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
    await load(entries?.length ?? 0);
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

  const players = props.members.filter((member) => member.role !== 'guest');
  const filtered = filter.severities.length > 0 || filter.categories.length > 0 || filter.player !== null;
  const time = new Intl.DateTimeFormat(props.lang, { dateStyle: 'medium', timeStyle: 'short' });

  const text = (entry: LogEntry) =>
    formatMessage(t.events[entry.event], {
      actor: (entry.actorId && people[entry.actorId]) || t.someone,
      member: (entry.subjectUserId && people[entry.subjectUserId]) || t.someone,
      character: (entry.characterId && names.get(entry.characterId)) || entry.details?.character || t.unknownCharacter,
      entry: (entry.contentId && titles?.get(entry.contentId)) || t.unknownEntry,
      quest: (entry.contentId && questTitles?.get(entry.contentId)) || t.unknownQuest,
      shop: (entry.contentId && shopNames?.get(entry.contentId)) || t.unknownShop,
      encounter: (entry.encounterId && encounterTitles.get(entry.encounterId)) || t.unknownEncounter,
    });

  return (
    <div className="space-y-6">
      <section aria-label={t.filtersLabel} className="space-y-4 rounded-xl border border-line bg-surface p-4">
        <div className="grid gap-4 lg:grid-cols-[auto_1fr]">
          <fieldset className="space-y-2">
            <legend className="text-xs font-semibold text-fg-secondary">{t.severityLabel}</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {LOG_SEVERITIES.map((severity) => (
                <Checkbox
                  key={severity}
                  label={t.severities[severity]}
                  checked={filter.severities.includes(severity)}
                  onChange={(on) => setFilter((current) => ({ ...current, severities: toggle(current.severities, severity, on) }))}
                />
              ))}
            </div>
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="text-xs font-semibold text-fg-secondary">{t.categoryLabel}</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {LOG_CATEGORIES.map((category) => (
                <Checkbox
                  key={category}
                  label={t.categories[category]}
                  checked={filter.categories.includes(category)}
                  onChange={(on) => setFilter((current) => ({ ...current, categories: toggle(current.categories, category, on) }))}
                />
              ))}
            </div>
          </fieldset>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {props.isDm && players.length > 1 && (
            <SelectField
              label={t.playerLabel}
              value={filter.player ?? ''}
              options={[{ value: '', label: t.allPlayers }, ...players.map((member) => ({ value: member.id, label: member.name || t.someone }))]}
              onChange={(value) => setFilter((current) => ({ ...current, player: value || null }))}
            />
          )}
          <SelectField
            label={t.sortLabel}
            value={filter.sort}
            options={LOG_SORTS.map((sort) => ({ value: sort, label: t.sorts[sort] }))}
            onChange={(sort) => setFilter((current) => ({ ...current, sort }))}
          />
        </div>
        {props.isDm && (
          <div className="flex flex-wrap items-center gap-3 border-t border-line-subtle pt-4">
            <span className="flex items-center gap-2 text-xs font-semibold text-fg-secondary">
              <Icon name="bell" />
              {t.notifyLabel}
            </span>
            <SegmentedControl
              label={t.notifyLabel}
              value={notifyLevel}
              options={LOG_NOTIFY_LEVELS.map((level) => ({ value: level, label: t.notifyLevels[level] }))}
              onChange={(level) => void changeNotify(level)}
            />
          </div>
        )}
      </section>

      {failed && <Alert tone="danger">{t.loadFailed}</Alert>}

      {entries === null && !failed && (
        <p className="flex items-center justify-center py-12 text-fg-muted">
          <Icon name="loader" className="animate-spin text-accent" />
        </p>
      )}

      {entries !== null && entries.length === 0 && <p className="py-8 text-center text-sm text-fg-muted">{filtered ? t.emptyFiltered : t.empty}</p>}

      {entries !== null && entries.length > 0 && (
        <ol className="space-y-2">
          {entries.map((entry) => {
            const style = SEVERITY_STYLE[entry.severity];
            const details = entry.details;
            return (
              <li key={entry.id} className={`flex gap-3 rounded-lg border bg-surface p-3 ${style.border}`}>
                <Icon name={style.icon} className={`mt-0.5 shrink-0 ${style.text}`} />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-sm text-fg">{text(entry)}</p>
                  <p className="flex flex-wrap gap-x-3 text-2xs text-fg-muted">
                    <span className={`font-semibold ${style.text}`}>{t.severities[entry.severity]}</span>
                    <span>{t.categories[entry.category]}</span>
                    <time dateTime={entry.createdAt}>{time.format(new Date(entry.createdAt))}</time>
                    {entry.category === 'encounter' && props.encounters && (
                      <a href={encountersPath(props.campaignPublicId)} className="font-semibold text-accent hover:underline">
                        {t.openEncounters}
                      </a>
                    )}
                    {entry.category === 'quest' && entry.contentId && questTitles?.has(entry.contentId) && (
                      <a href={questsPath(props.campaignPublicId, entry.contentId)} className="font-semibold text-accent hover:underline">
                        {t.openQuest}
                      </a>
                    )}
                    {entry.category === 'shop' && entry.contentId && shopNames?.has(entry.contentId) && (
                      <a href={shopsPath(props.campaignPublicId, entry.contentId)} className="font-semibold text-accent hover:underline">
                        {t.openShop}
                      </a>
                    )}
                    {entry.category === 'wiki' && entry.contentId && titles?.has(entry.contentId) && (
                      <a href={codexPath(props.campaignPublicId, entry.contentId)} className="font-semibold text-accent hover:underline">
                        {t.openEntry}
                      </a>
                    )}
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
              </li>
            );
          })}
        </ol>
      )}

      {hasMore && entries !== null && entries.length >= LOG_PAGE_SIZE && (
        <div className="flex justify-center">
          <Button variant="secondary" icon="chevron-down" busy={loadingMore} onClick={() => void loadMore()}>
            {t.loadMore}
          </Button>
        </div>
      )}
    </div>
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
