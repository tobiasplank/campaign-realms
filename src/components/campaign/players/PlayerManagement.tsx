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
import { useCallback, useEffect, useMemo, useState } from 'react';
import { withRules } from '../../base/withRules';
import { later } from '../../base/Later';
import Alert from '../../base/Alert';
import Icon from '../../base/Icon';
import Tabs, { tabPanelProps, type TabItem } from '../../base/Tabs';
import IdentityGate from '../../identity/IdentityGate';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/identity';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/players';
import type { TranslationDictionary } from '../../../i18n/en';
import type { Identity } from '../../../lib/crypto/identity';
import { formatMessage } from '../../../lib/ui/format';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import type { ContentSource } from '../../../lib/rules/srd521/content';
import type { CampaignModules } from '../../../types/database.types';
import { describeProblem } from './problemText';
import { splitProblems } from '../../../lib/characters/allowances';
import { checkCharacter } from '../../../lib/characters/campaignCheck';
import { contentForCharacter, loadCampaignContext } from '../../../lib/characters/campaignContext';
import { approvalNeed, checkedLevel, loadApprovalRules } from '../../../lib/characters/approvalNeed';
import { approvalTarget, openGrantedSection } from '../../../lib/characters/sharing';
import { canBringCharacters, isCampaignDm } from '../../../lib/rbac';
import type { CampaignCharacterRules } from '../../../lib/campaign/rules';
import { MAX_LEVEL } from '../../../lib/rules/srd521/levels';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import { createRulesLabels } from '../../character/labels';
import { useAdvancementFlags } from './useAdvancementFlags';
import { campaignPlayersPath } from '../../../lib/campaign/paths';
import { usePartyData } from '../workspace/usePartyData';
import CharacterOverview, { type OverviewCharacter } from './CharacterOverview';
import CharacterPoints, { type SheetPoints } from './OpenPoints';
import PartyRoster from './PartyRoster';
import { openCharacterCards, type CardSummary } from '../../../lib/campaign/characterCards';
import { fetchOpenItemRequests } from '../../../lib/campaign/inventoryStore';
import { useNpcSummaries } from './useNpcSummaries';
import { NEW_CHARACTER_PATH } from '../../../lib/characters/paths';
import { fetchCampaignPlayers } from '../../../lib/characters/client';
import type { PartyCast } from '../../../lib/campaign/party';
import type { CampaignCharacterRecord } from '../../../lib/characters/wire';
import type { CampaignPlayer } from '../../../lib/characters/server';
import type { CharacterCardSection, CharacterSheetSection } from '../../../lib/rules/srd521/parse';
import { tellArea, tellCount } from '../../../lib/ui/campaignEvents';
import { playersArea } from '../../../lib/campaign/navigation';

// Loaded when they are shown (fix plan S8)
const MembersPanel = later(() => import('./MembersPanel'), { spinner: true });
const NpcOverview = later(() => import('./NpcOverview'), { spinner: true });
const DistributionTab = later(() => import('../distribution/DistributionTab'), { spinner: true });
const KeyFingerprints = later(() => import('../workspace/KeyFingerprints'), { spinner: true });

const ASKED_TABLES = ['campaign_inventory_entries'] as const;

interface PlayerManagementProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  campaignPublicId: string;
  campaignTitle: string;
  /** DM roles check sheets and award experience; players see the parties */
  isDm: boolean;
  /** Content and rules for the sheet check (DM roles only) */
  sources: ContentSource[];
  modules: CampaignModules;
  rules: CampaignCharacterRules;
  /** Members other than guests may create or bring a character */
  canBring: boolean;
  members: CampaignPlayer[];
  records: CampaignCharacterRecord[];
}

type Status = 'unread' | 'draft' | 'pending' | 'changed' | 'approved';

interface CharacterRow {
  record: CampaignCharacterRecord;
  card: CharacterCardSection | null;
  status: Status;
  /** null when the sheet can't be opened */
  problems: SheetPoints | null;
}

const LIVE_TABLES = ['characters', 'character_edits', 'character_approvals', 'character_key_grants', 'campaign_content', 'campaign_party_members', 'campaign_members', 'campaigns'] as const;
const NO_ROWS: CharacterRow[] = [];

async function openRows(
  props: PlayerManagementProps,
  records: CampaignCharacterRecord[],
  identity: Identity,
  dictionary: TranslationDictionary,
): Promise<CharacterRow[]> {
  const keys = await ensureCampaignKeys(props.campaignId, identity);
  const [context, approvals] = await Promise.all([loadCampaignContext(props.campaignId, keys, identity), loadApprovalRules(props.campaignId, keys, identity)]);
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
        const value: CharacterSheetSection = sheet.value;
        const content = contentForCharacter(props.sources, context, record.id);
        // Characters of DM roles need no approval, so no level holds them
        const ownerIsDm = isCampaignDm(props.members.find((member) => member.id === record.owner.id)?.role);
        let maxLevel = ownerIsDm ? MAX_LEVEL : undefined;
        if (record.status === 'complete') {
          const need = await approvalNeed(approvalTarget(record), sheet, content, approvals);
          maxLevel ??= checkedLevel(need);
          status = ownerIsDm || need.settled ? 'approved' : need.state.kind;
        }
        const { problems: found, issues, resolved } = checkCharacter(value.build, content, props.rules, maxLevel);
        const labels = createRulesLabels(dictionary, props.lang, content, value.references);
        const points = approvals.allowancesOf(record.id);
        const { open: list, allowed } = splitProblems(found, issues, resolved, Array.isArray(points) ? points : []);
        const voice = { kind: 'dm' as const, name: (card.ok && card.value.name) || dictionary.characters.card.unnamed };
        problems = {
          list,
          messages: list.map((problem) => describeProblem(problem.issue, issues, resolved, labels, dictionary, props.lang, voice).text),
          allowed: allowed.length,
          unknown: !Array.isArray(points),
        };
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
      const body = await fetchCampaignPlayers(props.campaignId);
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
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `props` only changes with the page
  }, [records, identity, dictionary]);

  const requests = parties.memberships.filter((row) => row.status === 'requested').length;
  // Requests for items that wait for a DM role
  const [asked, setAsked] = useState<number | null>(null);
  const countAsked = useCallback(() => {
    if (!props.isDm) return;
    fetchOpenItemRequests(props.campaignId)
      .then(setAsked)
      .catch((err) => console.warn('[players] Counting requests for items failed:', err));
  }, [props.campaignId, props.isDm]);
  useEffect(countAsked, [countAsked]);
  useRealtime(props.campaignId, ASKED_TABLES, countAsked, { enabled: props.isDm, throttleMs: 1500 });
  /** Characters that wait for a DM role */
  const waiting = useMemo(() => new Map((rows ?? []).flatMap(({ record, status }) => (status === 'pending' || status === 'changed' ? [[record.id, status] as const] : []))), [rows]);
  // The server can't judge the sheets for the menu's badge; here they are counted, as on the dashboard
  useEffect(() => {
    if (!props.isDm || !rows || asked === null) return;
    tellCount('characters', requests + asked + waiting.size);
  }, [props.isDm, rows, asked, requests, waiting]);
  const memberNames = new Map(members.map((member) => [member.id, member.name]));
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
      portrait: row?.card?.portrait ?? cards.get(record.id)?.portrait ?? null,
      art: card?.art,
      ...(record.reserve ? { reserve: true as const } : {}),
      ...(record.status === 'complete' && !record.handoverPending ? { handOverable: true as const } : {}),
      ...(props.isDm && row ? { status: row.status, problems: row.problems } : {}),
    };
  });
  // Characters with a level up waiting or an open entry of their player
  const advancing = useAdvancementFlags(props.campaignId, identity, props.rules, overview);
  const owners = new Set(records.map((record) => record.owner.id));
  const without = members.filter((member) => !owners.has(member.id) && canBringCharacters(member.role)).map((member) => ({ id: member.id, name: member.name, avatarUrl: member.avatarUrl }));
  /** Member the members tab scrolls to (from "Change role" on a card) */
  const [focusMember, setFocusMember] = useState<string | null>(null);

  const tabs: TabItem<PlayerTab>[] = [
    { id: 'characters', label: t.tabs.characters, icon: 'users', ...(props.isDm && requests > 0 ? { count: requests } : { count: records.length }) },
    { id: 'members', label: t.tabs.members, icon: 'user-check', count: members.length },
    { id: 'npcs', label: t.tabs.npcs, icon: 'user' },
    ...(props.isDm ? [{ id: 'distribution' as const, label: t.tabs.distribution, icon: 'package' as const, ...(asked ? { count: asked } : {}) }] : []),
    { id: 'fingerprints', label: t.tabs.fingerprints, icon: 'fingerprint' },
  ];
  const [tab, setTab] = useTab(tabs.map((item) => item.id));

  const byId = new Map(overview.map((character) => [character.id, character]));
  const pointsOf = (id: string, asksToJoin: boolean) => {
    const character = byId.get(id);
    return character && rowById.has(id) ? <CharacterPoints asksToJoin={asksToJoin} character={character} campaignPublicId={props.campaignPublicId} dictionary={dictionary} /> : null;
  };

  /** Parties of one cast; parties created here get that cast */
  const roster = (cast: PartyCast) => (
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
      waiting={waiting}
      dictionary={dictionary}
      sources={props.sources}
      modules={props.modules}
      cast={cast}
      pointsOf={props.isDm ? pointsOf : null}
      onChanged={() => void reload()}
    />
  );

  return (
    <div className="space-y-6">
      {failed && <Alert tone="danger">{t.failed}</Alert>}
      <Tabs tabs={tabs} value={tab} onChange={setTab} label={t.tabsLabel} idPrefix={TAB_PREFIX} />

      <div {...tabPanelProps(TAB_PREFIX, 'characters', tab === 'characters')} className="space-y-8">
        {props.isDm && requests > 0 && <Alert tone="warning">{formatMessage(t.requestsOpen, { count: requests })}</Alert>}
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
              advancing={advancing}
              partySection={roster('pc')}
              userId={props.userId}
              identity={identity}
              nameOfAny={(id) => cards.get(id)?.name ?? npcs.find((npc) => npc.id === id)?.name ?? null}
              lang={props.lang}
              onChanged={() => void reload()}
              onManageMember={(id) => {
                setFocusMember(id);
                setTab('members');
                window.setTimeout(() => document.getElementById(`member-${id}`)?.scrollIntoView({ block: 'center' }), 50);
              }}
              newCharacterHref={props.canBring ? `${NEW_CHARACTER_PATH}?campaign=${props.campaignPublicId}&back=${encodeURIComponent(window.location.pathname + window.location.search)}` : null}
              dictionary={dictionary}
            />
          ))}
      </div>

      <div {...tabPanelProps(TAB_PREFIX, 'members', tab === 'members')}>
        {tab === 'members' && (
          <MembersPanel
            campaignId={props.campaignId}
            userId={props.userId}
            members={members}
            records={records}
            parties={parties}
            campaignTitle={props.campaignTitle}
            lang={props.lang}
            characterName={(id) => cards.get(id)?.name ?? null}
            focus={focusMember}
            onChanged={() => void reload()}
            dictionary={dictionary}
          />
        )}
      </div>

      <div {...tabPanelProps(TAB_PREFIX, 'npcs', tab === 'npcs')}>
        {tab === 'npcs' && (
          <NpcOverview
            campaignId={props.campaignId}
            campaignPublicId={props.campaignPublicId}
            lang={props.lang}
            isDm={props.isDm}
            identity={identity}
            members={members}
            parties={parties}
            partySection={roster('npc')}
            dictionary={dictionary}
          />
        )}
      </div>

      {props.isDm && (
        <div {...tabPanelProps(TAB_PREFIX, 'distribution', tab === 'distribution')} className="space-y-8">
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
                <DistributionTab campaignId={props.campaignId} campaignPublicId={props.campaignPublicId} identity={identity} records={records} members={members} parties={parties} sources={props.sources} dictionary={dictionary} lang={props.lang} />
              </section>
            </>
          )}
        </div>
      )}

      <div {...tabPanelProps(TAB_PREFIX, 'fingerprints', tab === 'fingerprints')}>
        {tab === 'fingerprints' && <KeyFingerprints lang={props.lang} userId={props.userId} campaignId={props.campaignId} />}
      </div>
    </div>
  );
}

type PlayerTab = 'characters' | 'members' | 'npcs' | 'distribution' | 'fingerprints';
const TAB_PREFIX = 'players';
const PLAYER_TABS: readonly PlayerTab[] = ['characters', 'members', 'npcs', 'distribution', 'fingerprints'];
/** Tabs that were merged or replaced; old links still land on their successor */
const FORMER_TABS: Record<string, PlayerTab> = { parties: 'characters', advancement: 'fingerprints' };

/** The open tab, kept in `?tab=` so links and reloads land on it */
function useTab(available: readonly PlayerTab[]): [PlayerTab, (tab: PlayerTab) => void] {
  const [tab, setTab] = useState<PlayerTab>('characters');
  useEffect(() => {
    const param = new URLSearchParams(window.location.search).get('tab') ?? '';
    const requested = FORMER_TABS[param] ?? param;
    const match = PLAYER_TABS.find((candidate) => candidate === requested);
    if (match && available.includes(match)) setTab(match);
    tellArea(playersArea(match && available.includes(match) ? match : null));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- read once on load
  }, []);
  const change = (next: PlayerTab) => {
    setTab(next);
    tellArea(playersArea(next));
    const url = new URL(window.location.href);
    url.searchParams.set('tab', next);
    window.history.replaceState(null, '', url);
  };
  return [available.includes(tab) ? tab : 'characters', change];
}

function PlayerManagement(props: PlayerManagementProps) {
  const dictionary = getTranslations(props.lang);
  return (
    <IdentityGate userId={props.userId} labels={dictionary.identity}>
      {(identity) => <Manager {...props} identity={identity} dictionary={dictionary} />}
    </IdentityGate>
  );
}

export default withRules(PlayerManagement);
