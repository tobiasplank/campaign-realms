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
import Tag from '../../base/Tag';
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
import { campaignCharacterPath } from '../../../lib/characters/paths';
import type { CampaignCharacterRules } from '../../../lib/campaign/rules';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import { createRulesLabels } from '../../character/labels';
import AdvancementManager, { type AdvancementCharacter } from './AdvancementManager';
import DistributionPanel from './DistributionPanel';
import { PartyAssign, PartyLine, usePartyData } from '../workspace/CampaignParties';
import PartyRoster from './PartyRoster';
import { openCharacterCards, type CardSummary } from '../../../lib/campaign/characterCards';
import type { CampaignCharacterRecord } from '../../../lib/characters/wire';
import type { CampaignPlayer } from '../../../lib/characters/server';
import type { CharacterCardSection, CharacterSheetSection } from '../../../lib/rules/srd521/parse';
import { deriveCharacterSheet } from '../../../lib/rules/srd521/derive';
import type { CharacterSheet } from '../../../lib/rules/srd521/types';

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
  /** Starting equipment derived from the sheet; the ledger adds on top */
  equipment: CharacterSheet['equipment'] | null;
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
      let equipment: CharacterRow['equipment'] = null;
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
        try {
          equipment = deriveCharacterSheet(value.build, content).equipment;
        } catch (err) {
          console.warn('[players] Deriving the starting equipment failed:', err);
        }
      }
      return { record, card: card.ok ? card.value : null, status, problems, equipment };
    }),
  );
}

function Manager({ identity, dictionary, ...props }: PlayerManagementProps & { identity: Identity; dictionary: TranslationDictionary }) {
  const t = dictionary.players;
  const [members, setMembers] = useState(props.members);
  const [records, setRecords] = useState(props.records);
  const [rows, setRows] = useState<CharacterRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [cards, setCards] = useState<Map<string, CardSummary>>(new Map());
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
  const byOwner = new Map<string, CharacterRow[]>();
  for (const row of rows ?? []) byOwner.set(row.record.owner.id, [...(byOwner.get(row.record.owner.id) ?? []), row]);
  const roleOrder = ['owner', 'co_owner', 'dm', 'player', 'guest'];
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
  const startingEquipment = new Map<string, CharacterSheet['equipment']>();
  for (const row of rows ?? []) if (row.equipment) startingEquipment.set(row.record.id, row.equipment);
  const sorted = [...members].sort((a, b) => roleOrder.indexOf(a.role) - roleOrder.indexOf(b.role) || a.name.localeCompare(b.name));

  const roster = (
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
      memberNames={memberNames}
      dictionary={dictionary}
    />
  );
  if (!props.isDm) return roster;

  return (
    <div className="space-y-8">
      {failed && <Alert tone="danger">{t.failed}</Alert>}
      {requests > 0 && (
        <Alert tone="warning">{formatMessage(t.requestsOpen, { count: requests })}</Alert>
      )}

      {roster}

      <section className="space-y-3" aria-labelledby="players-members">
        <h2 id="players-members" className="font-serif text-lg font-bold text-heading">
          {t.membersHeading}
        </h2>
        {!rows && !failed ? (
          <p className="flex items-center gap-2 text-sm text-fg-muted">
            <Icon name="loader" className="animate-spin text-accent" />
            {t.loading}
          </p>
        ) : (
          <ul className="space-y-3">
            {sorted.map((member) => {
              const characters = byOwner.get(member.id) ?? [];
              return (
                <li key={member.id} className="rounded-xl border border-line bg-surface p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold text-fg">{member.name || t.unnamedMember}</p>
                    <span className="text-xs text-fg-muted">{dictionary.roles[member.role]}</span>
                  </div>
                  {characters.length === 0 ? (
                    <p className="text-xs text-fg-muted">{t.noCharacter}</p>
                  ) : (
                    <ul className="divide-y divide-line-subtle">
                      {characters.map((row) => (
                        <CharacterLine
                          key={row.record.id}
                          row={row}
                          href={campaignCharacterPath(props.campaignPublicId, row.record.publicId)}
                          takeoverHref={`/campaigns/${props.campaignPublicId}/players/${row.record.publicId}/review`}
                          expanded={open === row.record.id}
                          onToggle={() => setOpen(open === row.record.id ? null : row.record.id)}
                          parties={parties}
                          campaignId={props.campaignId}
                          dictionary={dictionary}
                        />
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {rows && (
        <section className="space-y-3" aria-labelledby="players-distribution">
          <h2 id="players-distribution" className="font-serif text-lg font-bold text-heading">
            {dictionary.distribution.heading}
          </h2>
          <DistributionPanel
            campaignId={props.campaignId}
            identity={identity}
            rules={props.rules}
            characters={advancing}
            startingEquipment={startingEquipment}
            parties={parties}
            sources={props.sources}
            dictionary={dictionary}
            lang={props.lang}
          />
        </section>
      )}

      {props.rules.advancement !== 'free' && rows && (
        <section className="space-y-3" aria-labelledby="players-advancement">
          <h2 id="players-advancement" className="font-serif text-lg font-bold text-heading">
            {dictionary.advancement.heading}
          </h2>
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
        </section>
      )}
    </div>
  );
}

function CharacterLine({
  row,
  href,
  takeoverHref,
  expanded,
  onToggle,
  parties,
  campaignId,
  dictionary,
}: {
  row: CharacterRow;
  href: string;
  takeoverHref: string;
  expanded: boolean;
  onToggle: () => void;
  parties: ReturnType<typeof usePartyData>;
  campaignId: string;
  dictionary: TranslationDictionary;
}) {
  const t = dictionary.players;
  const review = dictionary.characters.review;
  const { card, status, problems } = row;
  const count = problems?.list.length ?? 0;
  return (
    <li className="py-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <p className="font-semibold text-sm text-fg truncate">{card?.name ?? dictionary.characters.card.unnamed}</p>
          <p className="text-xs text-fg-muted">
            {[card?.classLabel, card ? formatMessage(dictionary.characters.card.level, { level: card.level }) : null].filter(Boolean).join(' · ')}
          </p>
          <PartyLine characterId={row.record.id} data={parties} labels={dictionary.parties} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* Tags only for states that need action */}
          {(status === 'pending' || status === 'changed') && <Tag variant="warning">{review.status[status]}</Tag>}
          {problems === null && <span className="text-xs text-fg-muted">{t.sheetLocked}</span>}
          <button type="button" className="realm-details-link" aria-expanded={expanded} onClick={onToggle}>
            {count > 0 ? formatMessage(t.problemCount, { count }) : t.more}
          </button>
          {count > 0 && (
            <a className="realm-btn realm-btn--primary realm-btn--sm" href={takeoverHref}>
              <Icon name="list-checks" />
              {t.takeOver}
            </a>
          )}
          <a className="realm-btn realm-btn--secondary realm-btn--sm" href={href}>
            <Icon name="eye" />
            {t.review}
          </a>
        </div>
      </div>
      {expanded && (
        <div className="rounded-lg border border-line-subtle bg-surface-sunken p-3 space-y-3">
          {problems && count > 0 && (
          <ol className="space-y-1.5">
            {problems.list.map((problem, index) => (
              <li key={`${problem.issue.code}|${problem.issue.path ?? ''}`} className="flex flex-wrap items-baseline gap-2 text-sm">
                <span className="text-2xs font-semibold uppercase tracking-wider text-fg-faint">{t.stages[problem.stage]}</span>
                <span className="text-fg">{problems.messages[index]}</span>
              </li>
            ))}
          </ol>
          )}
          {problems && count === 0 && <p className="text-xs text-fg-muted">{t.noProblems}</p>}
          <div>
            <p className="text-xs font-semibold text-fg-secondary mb-2">{dictionary.parties.assign}</p>
            <PartyAssign campaignId={campaignId} characterId={row.record.id} isDm data={parties} labels={dictionary.parties} />
          </div>
        </div>
      )}
    </li>
  );
}

export default function PlayerManagement(props: PlayerManagementProps) {
  const dictionary = getTranslations(props.lang);
  return (
    <IdentityGate userId={props.userId} labels={dictionary.identity}>
      {(identity) => <Manager {...props} identity={identity} dictionary={dictionary} />}
    </IdentityGate>
  );
}
