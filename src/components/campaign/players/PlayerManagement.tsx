/**
 * Player management (plan section 7.11, phase 10c; plan 20261211 section 3):
 * the group's areas of every campaign, one page each since the redesign:
 * characters, NPCs, the distribution and the members. Every member sees the
 * adventuring parties with their characters and players (Roster) and manages
 * what is theirs. DM roles also see where each sheet stands, with its
 * problems sorted by dependency.
 *
 * Sheets are opened with the DM key and checked against the content the
 * character may use (SRD as the campaign changed it plus its unlocks), all
 * in the browser.
 */
import { useCallback, useEffect, useState } from 'react';
import { withRules } from '../../base/withRules';
import { later } from '../../base/Later';
import Alert from '../../base/Alert';
import Icon from '../../base/Icon';
import { LoadingNote } from '../../base/Placeholder';
import IdentityGate from '../../identity/IdentityGate';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/identity';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/players';
import type { TranslationDictionary } from '../../../i18n/en';
import type { Identity } from '../../../lib/crypto/identity';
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
import { useAdvancements } from './useAdvancementFlags';
import { knownMemberships } from '../../../lib/campaign/parties';
import { campaignPlayersPath } from '../../../lib/campaign/paths';
import { usePartyData } from '../workspace/usePartyData';
import CharacterOverview from './CharacterOverview';
import type { ApprovalStatus, CheckedSheet, SheetPoints } from './OpenPoints';
import type { RosterShared } from './Roster';
import { openCharacterCards, type CardSummary } from '../../../lib/campaign/characterCards';
import { fetchOpenItemRequests } from '../../../lib/campaign/inventoryStore';
import { useNpcs } from './useNpcs';
import { NEW_CHARACTER_PATH } from '../../../lib/characters/paths';
import { fetchCampaignPlayers } from '../../../lib/characters/client';
import type { CampaignCharacterRecord } from '../../../lib/characters/wire';
import type { CampaignPlayer } from '../../../lib/characters/server';
import type { CharacterCardSection, CharacterSheetSection } from '../../../lib/rules/srd521/parse';
import { tellCount } from '../../../lib/ui/campaignEvents';
import type { PlayersArea } from '../../../lib/campaign/navigation';

// Loaded when they are shown (fix plan S8)
const MembersPanel = later(() => import('./MembersPanel'), { spinner: true });
const NpcOverview = later(() => import('./NpcOverview'), { spinner: true });
const DistributionTab = later(() => import('../distribution/DistributionTab'), { spinner: true });

const ASKED_TABLES = ['campaign_inventory_entries'] as const;

interface PlayerManagementProps {
  area: PlayersArea;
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

interface CharacterRow {
  record: CampaignCharacterRecord;
  card: CharacterCardSection | null;
  status: ApprovalStatus;
  /** null when the sheet can't be opened */
  problems: SheetPoints | null;
}

const LIVE_TABLES = ['characters', 'character_edits', 'character_approvals', 'character_key_grants', 'campaign_content', 'campaign_party_members', 'campaign_members', 'campaigns'] as const;
const NO_ROWS: CharacterRow[] = [];

async function openRows(
  props: Omit<PlayerManagementProps, 'area'>,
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
      let status: ApprovalStatus = 'draft';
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

function Manager({ identity, dictionary, area, ...props }: PlayerManagementProps & { identity: Identity; dictionary: TranslationDictionary }) {
  const t = dictionary.players;
  const [members, setMembers] = useState(props.members);
  const [records, setRecords] = useState(props.records);
  const [rows, setRows] = useState<CharacterRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [cards, setCards] = useState<Map<string, CardSummary>>(new Map());
  /** Null while the cards are read, false when none could be */
  const [cardsRead, setCardsRead] = useState<boolean | null>(null);
  const npcs = useNpcs(props.campaignId, identity);
  const loadedParties = usePartyData(props.campaignId, identity, props.lang);
  const parties = props.isDm
    ? loadedParties
    : {
        ...loadedParties,
        memberships: knownMemberships(loadedParties.memberships, {
          named: new Set([...records, ...npcs.npcs.filter(({ name }) => name !== null)].map(({ id }) => id)),
          own: new Set(records.filter(({ owner }) => owner.id === props.userId).map(({ id }) => id)),
        }),
      };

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
      .then((next) => {
        if (!active) return;
        setCards(next);
        setCardsRead(true);
      })
      .catch((err) => {
        console.warn('[players] Opening character cards failed:', err);
        if (active) setCardsRead((before) => before ?? false);
      });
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
  // The server can't judge the sheets for the menu's badge; here they are counted, as on the dashboard
  useEffect(() => {
    if (!props.isDm || !rows || asked === null) return;
    tellCount('characters', requests + asked + rows.filter(({ status }) => status === 'pending' || status === 'changed').length);
  }, [props.isDm, rows, asked, requests]);

  const sheets = new Map<string, CheckedSheet>(
    props.isDm ? (rows ?? []).map(({ record, card, status, problems }) => [record.id, { publicId: record.publicId, name: card?.name || dictionary.characters.card.unnamed, status, problems }]) : [],
  );
  // Characters with a level up waiting, and open entries of their players
  const advancements = useAdvancements(
    props.campaignId,
    identity,
    props.rules,
    records.map((record) => ({ id: record.id, ownerId: record.owner.id, level: cards.get(record.id)?.level ?? null })),
  );
  const owners = new Set(records.map((record) => record.owner.id));
  const without = members.filter((member) => !owners.has(member.id) && canBringCharacters(member.role)).map((member) => ({ id: member.id, name: member.name, avatarUrl: member.avatarUrl }));

  const shared: RosterShared = {
    campaignId: props.campaignId,
    campaignPublicId: props.campaignPublicId,
    userId: props.userId,
    identity,
    lang: props.lang,
    isDm: props.isDm,
    parties,
    records,
    cards,
    npcs: npcs.npcs,
    memberNames: new Map(members.map((member) => [member.id, member.name])),
    sources: props.sources,
    modules: props.modules,
    dictionary,
    onChanged: () => {
      void reload();
      npcs.reload();
    },
  };

  if (area === 'npcs') return <NpcOverview shared={shared} npcs={npcs} members={members} />;
  if (area === 'members')
    return (
      <MembersPanel
        campaignId={props.campaignId}
        userId={props.userId}
        members={members}
        records={records}
        parties={parties}
        campaignTitle={props.campaignTitle}
        lang={props.lang}
        characterName={(id) => cards.get(id)?.name ?? null}
        onChanged={() => void reload()}
        dictionary={dictionary}
      />
    );
  if (area === 'distribution')
    return (
      <div className="space-y-8">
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
      </div>
    );
  return (
    <>
      {failed && (
        <Alert tone="danger" className="mb-6">
          {t.failed}
        </Alert>
      )}
      {cardsRead === null || (props.isDm && !rows && !failed) ? (
        <LoadingNote>{t.loading}</LoadingNote>
      ) : (
        <CharacterOverview
          shared={shared}
          sheets={sheets}
          cardsRead={cardsRead}
          without={without}
          advancements={advancements}
          rules={props.rules}
          asked={asked ?? 0}
          newCharacterHref={props.canBring ? `${NEW_CHARACTER_PATH}?campaign=${props.campaignPublicId}&back=${encodeURIComponent(window.location.pathname + window.location.search)}` : null}
        />
      )}
    </>
  );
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
