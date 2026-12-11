/**
 * Player management (plan section 7.11, phase 10c; plan 20261211 section 3):
 * a fixed area of every campaign. Every member sees the adventuring parties
 * with their characters and players (PartyRoster) and manages what is
 * theirs. DM roles also see members with approval state, problems of each
 * sheet sorted by dependency, and experience.
 *
 * Sheets are opened with the DM key and checked against the content the
 * character may use (SRD as the campaign changed it plus its unlocks), all
 * in the browser.
 */
import { useCallback, useEffect, useState } from 'react';
import Alert from '../../base/Alert';
import Icon from '../../base/Icon';
import Tabs, { tabPanelProps, type TabItem } from '../../base/Tabs';
import IdentityGate from '../../identity/IdentityGate';
import { getTranslations, type Locale } from '../../../i18n';
import type { TranslationDictionary } from '../../../i18n/en';
import type { Identity } from '../../../lib/crypto/identity';
import { formatMessage } from '../../../lib/ui/format';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import type { ContentSource } from '../../../lib/rules/srd521/content';
import type { Problem } from '../../../lib/rules/srd521/problems';
import { checkCharacter, contentForCharacter, loadCampaignContext } from '../../../lib/characters/campaignCheck';
import { approvalState, approvalTarget, openGrantedSection } from '../../../lib/characters/sharing';
import type { CampaignCharacterRules } from '../../../lib/campaign/rules';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import { createRulesLabels } from '../../character/labels';
import AdvancementManager, { type AdvancementCharacter } from './AdvancementManager';
import { campaignPlayersPath } from '../../../lib/campaign/dashboard';
import DistributionHistory from '../distribution/DistributionHistory';
import { usePartyData } from '../workspace/CampaignParties';
import CharacterOverview, { type OverviewCharacter } from './CharacterOverview';
import NpcOverview from './NpcOverview';
import PartyRoster from './PartyRoster';
import { openCharacterCards, type CardSummary } from '../../../lib/campaign/characterCards';
import { useNpcSummaries } from './useNpcSummaries';
import type { CampaignCharacterRecord } from '../../../lib/characters/wire';
import type { CampaignPlayer } from '../../../lib/characters/server';
import type { CharacterCardSection, CharacterSheetSection } from '../../../lib/rules/srd521/parse';

interface PlayerManagementProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  campaignPublicId: string;
  /** DM roles check sheets and award experience; players see the parties */
  isDm: boolean;
  /** Content and rules for the sheet check (DM roles only) */
  sources: ContentSource[];
  rules: CampaignCharacterRules;
  members: CampaignPlayer[];
  records: CampaignCharacterRecord[];
}

type Status = 'draft' | 'pending' | 'changed' | 'approved';

interface CharacterRow {
  record: CampaignCharacterRecord;
  card: CharacterCardSection | null;
  status: Status;
  /** null when the sheet can't be opened */
  problems: { list: Problem[]; messages: string[] } | null;
}

const LIVE_TABLES = ['characters', 'character_approvals', 'character_key_grants', 'campaign_content', 'campaign_party_members', 'campaign_members'] as const;
const NO_ROWS: CharacterRow[] = [];

async function openRows(
  props: PlayerManagementProps,
  records: CampaignCharacterRecord[],
  identity: Identity,
  dictionary: TranslationDictionary,
): Promise<CharacterRow[]> {
  const keys = await ensureCampaignKeys(props.campaignId, identity);
  const context = await loadCampaignContext(props.campaignId, keys, identity);
  return Promise.all(
    records.map(async (record): Promise<CharacterRow> => {
      const ownerKeys = record.owner.signingKeys;
      const [card, sheet] = await Promise.all([
        openGrantedSection(record.id, 'card', record.sections.card, ownerKeys, keys),
        openGrantedSection(record.id, 'sheet', record.sections.sheet, ownerKeys, keys),
      ]);
      let status: Status = 'draft';
      let problems: CharacterRow['problems'] = null;
      if (sheet.ok) {
        if (record.status === 'complete') {
          const state = await approvalState(approvalTarget(record), sheet.plaintext);
          status = state.kind;
        }
        const value: CharacterSheetSection = sheet.value;
        const content = contentForCharacter(props.sources, context, record.id);
        const list = checkCharacter(value.build, content, props.rules).problems;
        const labels = createRulesLabels(dictionary, props.lang, content, value.references);
        problems = { list, messages: list.map((problem) => labels.issue(problem.issue)) };
      }
      return { record, card: card.ok ? card.value : null, status, problems };
    }),
  );
}

function Manager({ identity, dictionary, ...props }: PlayerManagementProps & { identity: Identity; dictionary: TranslationDictionary }) {
  const t = dictionary.players;
  const [members, setMembers] = useState(props.members);
  const [records, setRecords] = useState(props.records);
  const [rows, setRows] = useState<CharacterRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [cards, setCards] = useState<Map<string, CardSummary>>(new Map());
  const npcs = useNpcSummaries(props.campaignId, identity);
  const parties = usePartyData(props.campaignId, identity, props.lang);

  const reload = useCallback(async () => {
    try {
      const response = await fetch(`/api/campaigns/${props.campaignId}/characters?players=1`);
      if (!response.ok) return;
      const body = (await response.json()) as { members: CampaignPlayer[]; records: CampaignCharacterRecord[] };
      if (!Array.isArray(body.members) || !Array.isArray(body.records)) return;
      setMembers(body.members);
      setRecords(body.records);
    } catch (err) {
      console.error('[players] Reloading failed:', err);
    }
  }, [props.campaignId]);
  useRealtime(props.campaignId, LIVE_TABLES, () => void reload(), { throttleMs: 1500 });

  useEffect(() => {
    let active = true;
    openCharacterCards(props.campaignId, records, identity)
      .then((next) => active && setCards(next))
      .catch((err) => console.warn('[players] Opening character cards failed:', err));
    return () => {
      active = false;
    };
  }, [props.campaignId, records, identity]);

  useEffect(() => {
    if (!props.isDm) {
      setRows(NO_ROWS);
      return;
    }
    let active = true;
    openRows(props, records, identity, dictionary)
      .then((next) => {
        if (!active) return;
        setRows(next);
        setFailed(false);
      })
      .catch((err) => {
        console.error('[players] Opening the characters failed:', err);
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
    // `props` only changes with the page
  }, [records, identity, dictionary]);

  const requests = parties.memberships.filter((row) => row.status === 'requested').length;
  const memberNames = new Map(members.map((member) => [member.id, member.name]));
  const advancing: AdvancementCharacter[] = (rows ?? [])
    .filter((row) => row.record.status === 'complete' && row.card)
    .map((row) => ({
      id: row.record.id,
      name: row.card?.name || dictionary.advancement.unknownCharacter,
      ownerId: row.record.owner.id,
      ownerName: memberNames.get(row.record.owner.id) || t.unnamedMember,
      level: row.card?.level ?? null,
    }));

  // Player characters for the overview: DM roles with approval state and open points
  const rowById = new Map((rows ?? []).map((row) => [row.record.id, row]));
  const overview: OverviewCharacter[] = records.map((record) => {
    const row = rowById.get(record.id);
    const card = row?.card ?? cards.get(record.id) ?? null;
    return {
      id: record.id,
      publicId: record.publicId,
      name: card?.name || null,
      classLabel: card?.classLabel || null,
      level: card?.level ?? null,
      ownerId: record.owner.id,
      ownerName: memberNames.get(record.owner.id) || record.owner.name,
      ...(props.isDm && row ? { status: row.status, problems: row.problems } : {}),
    };
  });
  const owners = new Set(records.map((record) => record.owner.id));
  const without = members.filter((member) => !owners.has(member.id) && member.role !== 'guest').map((member) => ({ id: member.id, name: member.name }));

  const tabs: TabItem<PlayerTab>[] = [
    { id: 'parties', label: t.tabs.parties, icon: 'flag', ...(props.isDm && requests > 0 ? { count: requests } : {}) },
    { id: 'characters', label: t.tabs.characters, icon: 'users', count: records.length },
    { id: 'npcs', label: t.tabs.npcs, icon: 'user' },
    ...(props.isDm ? [{ id: 'distribution' as const, label: t.tabs.distribution, icon: 'package' as const }] : []),
    ...(props.isDm && props.rules.advancement !== 'free' ? [{ id: 'advancement' as const, label: t.tabs.advancement, icon: 'level-up' as const }] : []),
  ];
  const [tab, setTab] = useTab(tabs.map((item) => item.id));

  return (
    <div className="space-y-6">
      {failed && <Alert tone="danger">{t.failed}</Alert>}
      <Tabs tabs={tabs} value={tab} onChange={setTab} label={t.tabsLabel} idPrefix={TAB_PREFIX} />

      <div {...tabPanelProps(TAB_PREFIX, 'parties', tab === 'parties')} className="space-y-4">
        {props.isDm && requests > 0 && <Alert tone="warning">{formatMessage(t.requestsOpen, { count: requests })}</Alert>}
        {tab === 'parties' && (
          <PartyRoster
            campaignId={props.campaignId}
            campaignPublicId={props.campaignPublicId}
            userId={props.userId}
            identity={identity}
            lang={props.lang}
            isDm={props.isDm}
            parties={parties}
            records={records}
            cards={cards}
            npcs={npcs}
            memberNames={memberNames}
            dictionary={dictionary}
            sources={props.sources}
          />
        )}
      </div>

      <div {...tabPanelProps(TAB_PREFIX, 'characters', tab === 'characters')}>
        {tab === 'characters' &&
          (props.isDm && !rows && !failed ? (
            <p className="flex items-center gap-2 text-sm text-fg-muted">
              <Icon name="loader" className="animate-spin text-accent" />
              {t.loading}
            </p>
          ) : (
            <CharacterOverview
              characters={overview}
              without={without}
              isDm={props.isDm}
              campaignId={props.campaignId}
              campaignPublicId={props.campaignPublicId}
              parties={parties}
              dictionary={dictionary}
            />
          ))}
      </div>

      <div {...tabPanelProps(TAB_PREFIX, 'npcs', tab === 'npcs')}>
        {tab === 'npcs' && (
          <NpcOverview campaignId={props.campaignId} campaignPublicId={props.campaignPublicId} lang={props.lang} isDm={props.isDm} identity={identity} members={members} parties={parties} dictionary={dictionary} />
        )}
      </div>

      {props.isDm && (
        <div {...tabPanelProps(TAB_PREFIX, 'distribution', tab === 'distribution')} className="space-y-4">
          {tab === 'distribution' && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line-subtle bg-surface-sunken/40 p-4">
                <div className="min-w-0 space-y-1">
                  <h2 id="players-distribution" className="font-serif text-lg font-bold text-heading">
                    {dictionary.distribution.heading}
                  </h2>
                  <p className="text-xs text-fg-muted">{dictionary.distribution.openHint}</p>
                </div>
                <a className="realm-btn realm-btn--primary realm-btn--md" href={`${campaignPlayersPath(props.campaignPublicId)}/distribute`}>
                  <Icon name="package" />
                  {dictionary.distribution.open}
                </a>
              </div>
              <section aria-labelledby="players-distribution">
                <DistributionHistory campaignId={props.campaignId} identity={identity} records={records} members={members} parties={parties} sources={props.sources} dictionary={dictionary} lang={props.lang} />
              </section>
            </>
          )}
        </div>
      )}

      {props.isDm && props.rules.advancement !== 'free' && (
        <div {...tabPanelProps(TAB_PREFIX, 'advancement', tab === 'advancement')}>
          {tab === 'advancement' && rows && (
            <AdvancementManager
              campaignId={props.campaignId}
              identity={identity}
              rules={props.rules}
              characters={advancing}
              parties={parties}
              memberNames={memberNames}
              dictionary={dictionary}
              lang={props.lang}
            />
          )}
        </div>
      )}
    </div>
  );
}

type PlayerTab = 'parties' | 'characters' | 'npcs' | 'distribution' | 'advancement';
const TAB_PREFIX = 'players';
const PLAYER_TABS: readonly PlayerTab[] = ['parties', 'characters', 'npcs', 'distribution', 'advancement'];

/** The open tab, kept in `?tab=` so links and reloads land on it */
function useTab(available: readonly PlayerTab[]): [PlayerTab, (tab: PlayerTab) => void] {
  const [tab, setTab] = useState<PlayerTab>('parties');
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get('tab');
    const match = PLAYER_TABS.find((candidate) => candidate === requested);
    if (match && available.includes(match)) setTab(match);
    // Read once on load
  }, []);
  const change = (next: PlayerTab) => {
    setTab(next);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', next);
    window.history.replaceState(null, '', url);
  };
  return [available.includes(tab) ? tab : 'parties', change];
}

export default function PlayerManagement(props: PlayerManagementProps) {
  const dictionary = getTranslations(props.lang);
  return (
    <IdentityGate userId={props.userId} labels={dictionary.identity}>
      {(identity) => <Manager {...props} identity={identity} dictionary={dictionary} />}
    </IdentityGate>
  );
}
