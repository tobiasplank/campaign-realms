/**
 * Character page (/characters/<public_id>): decrypts all sections in the
 * browser and shows card, sheet and story, with edit, duplicate, delete and
 * "delete older versions". Complete characters are playable: rolls from the
 * sheet, hit points, uses, rests and Heroic Inspiration as the frame around
 * the portrait (play state in the `state` section), and the roll log button
 * at the bottom right.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { withRules } from '../base/withRules';
import Alert from '../base/Alert';
import BackLink from '../base/BackLink';
import Icon from '../base/Icon';
import { later } from '../base/Later';
import IdentityGate from '../identity/IdentityGate';
import { RollStreamProvider } from '../play/RollStream';
import { RepairLinkContext } from './useRepairOffers';
import { useInventoryLedger } from './useInventoryLedger';
import CharacterSheetTabs from './sheet/CharacterSheetTabs';
import Tag from '../base/Tag';
import { CharacterHeader, LevelUpLink, OwnerActions, type HeadParts } from './CharacterHeader';
import SheetLayout from './SheetLayout';
import type { LevelUpNoticeProps } from './levelUp/LevelUpNotice';
import { LEVEL_UP_EVENT } from '../../lib/characters/levelUpEvent';
import { stillHead } from './sheet/CoreStats';
import PortraitImage from './PortraitImage';
import RekeyNotice from './RekeyNotice';
import { CampaignApproval } from './CampaignSharing';
import { createRulesLabels } from './labels';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/advancing';
import '../../i18n/parts/base';
import '../../i18n/parts/rollStream';
import '../../i18n/parts/characterWizard';
import '../../i18n/parts/characters';
import '../../i18n/parts/dashboards';
import '../../i18n/parts/identity';
import '../../i18n/parts/advancement';
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../../lib/ui/format';
import type { Identity } from '../../lib/crypto/identity';
import { isStateShared, PLAY_STATE_SHARE, type ApprovalRecord, type CharacterRecord } from '../../lib/characters/wire';
import { shareSection } from '../../lib/characters/sharing';
import { mayFollow } from '../../lib/characters/cardFollow';
import { resolveBuild } from '../../lib/rules/srd521/choices';
import { ensureCampaignKeys } from '../../lib/campaign/keys';
import { campaignPath, textBoardPath } from '../../lib/campaign/invites';
import { characterConformPath, characterEditPath, characterLevelUpPath, characterPath, characterCheckpointsPath } from '../../lib/characters/paths';
import { earnedLevel, levelUpAvailable, xpForLevel } from '../../lib/rules/srd521/advancement';
import AdvancementEntry from '../play/AdvancementEntry';
import LevelGrant from '../play/LevelGrant';
import XpBar from '../play/XpBar';
import { toConformRules, toRulesOptions, type CampaignCharacterRules } from '../../lib/campaign/rules';
import { reportSheetSave } from './logReport';
import { hasRuleConflicts } from '../../lib/rules/srd521/conform';
import { useAdvancement } from '../play/useAdvancement';
import {
  CharacterApiError,
  deleteCharacter,
  duplicateCharacter,
  fetchApprovals,
  fetchOwnCharacter,
  openOwnSection,
  saveSectionWithLog,
  storeSection,
  type SectionHandle,
  type SectionValues,
} from '../../lib/characters/client';
import type { Companion } from '../../lib/rules/srd521/companions';
import type { CompanionEdit } from './sheet/CompanionsTab';
import type { SpellbookEdit } from './sheet/CopySpell';
import { collectReferences } from '../../lib/rules/srd521/references';
import type { ContentSource, RulesContent } from '../../lib/rules/srd521/content';
import CampaignRulesGate from './CampaignRulesGate';
import EditGate from './EditGate';
import { useAllowances } from './useAllowances';
import { useCampaignSheet } from './useCampaignSheet';
import { useOwnRecord } from './useOwnRecord';
import { useApprovalNeed } from './useApprovalNeed';
import { useCardFollow } from './useCardFollow';
import { useGiftBooking } from './useGiftBooking';
import { queueToast, showToast } from '../../lib/ui/toast';
import { whenIdle } from '../../lib/ui/whenIdle';
import { useRealtime } from '../../lib/realtime/useRealtime';
import type { CharacterSheetSection } from '../../lib/rules/srd521/parse';
import type { CharacterPlayState } from '../../lib/play/state';
import RollLogButton from '../play/RollLogButton';
import { SheetPapersProvider } from '../documents/SheetPapers';
import { SheetQuestsProvider } from '../quests/SheetQuests';
import type { CampaignModules } from '../../types/database.types';
import { PlaySession, PlayableSheet, type PlaySessionValue } from '../play/PlayableSheet';
import { ownRebase } from '../play/ownPlayState';
import type { PlayStateWriter } from '../play/usePlayState';
import '../../styles/sheet.css';

const StandingWaits = later(() => import('../play/StandingWaits'));

const LevelUpNotice = later<LevelUpNoticeProps>(() => import('./levelUp/LevelUpNotice'), { start: 'idle', event: LEVEL_UP_EVENT, failed: (props) => props.onMissing?.() });

const SheetFixes = later(() => import('./SheetFixes'));
// Without it nobody knows which points it shows, so the sheet shows them all itself
const ProposalPanel = later(() => import('./ProposalPanel'), { failed: ({ onPoints }) => onPoints(NOTHING_ASKED) });

interface CharacterPageProps {
  lang: Locale;
  userId: string;
  sources: ContentSource[];
  record: CharacterRecord;
  /** The character's campaign, when it plays in one, with how it advances characters */
  campaign: ({ id: string; publicId: string; title: string; rules: CampaignCharacterRules; ownerIsDm?: boolean; spellsAfterRest?: boolean; modules: CampaignModules } & Pick<CampaignCharacterRules, 'advancement' | 'playerAdvancement'>) | null;
  approvals: ApprovalRecord[];
}

const NOTHING_ASKED: ReadonlySet<string> = new Set();

interface Opened {
  card: SectionValues['card'] | null;
  cardHandle: SectionHandle | null;
  sheet: SectionValues['sheet'] | null;
  /** Key and revision of the sheet, to store companion changes */
  sheetHandle: SectionHandle | null;
  story: SectionValues['story'] | null;
  state: { value: CharacterPlayState; handle: SectionHandle } | null;
  /** The stored play state exists but can't be read */
  stateDamaged: boolean;
  sheetPlaintext: Uint8Array | null;
  damaged: boolean;
  rollback: boolean;
}

async function openAll(record: CharacterRecord, identity: Identity): Promise<Opened> {
  const results = await Promise.all([
    openOwnSection(record.id, 'card', record.sections.card, identity),
    openOwnSection(record.id, 'sheet', record.sections.sheet, identity),
    openOwnSection(record.id, 'story', record.sections.story, identity),
  ]);
  const state = await openOwnSection(record.id, 'state', record.sections.state, identity);
  const [card, sheet, story] = results;
  return {
    card: card.ok ? card.value : null,
    cardHandle: card.ok ? card.handle : null,
    sheet: sheet.ok ? sheet.value : null,
    sheetHandle: sheet.ok ? sheet.handle : null,
    story: story.ok ? story.value : null,
    state: state.ok ? { value: state.value, handle: state.handle } : null,
    stateDamaged: !state.ok && state.reason === 'damaged',
    sheetPlaintext: sheet.ok ? sheet.plaintext : null,
    damaged: results.some((result) => !result.ok && result.reason === 'damaged'),
    rollback: results.some((result) => result.ok && result.rollback),
  };
}

function View({
  record,
  identity,
  content,
  dictionary,
  lang,
  campaign,
  approvals,
  onCardStored,
}: {
  onCardStored: () => Promise<void>;
  campaign: CharacterPageProps['campaign'];
  approvals: ApprovalRecord[];
  record: CharacterRecord;
  identity: Identity;
  content: RulesContent;
  dictionary: TranslationDictionary;
  lang: Locale;
}) {
  const t = dictionary.characters;
  const [opened, setOpened] = useState<Opened | null>(null);
  const references = opened?.sheet?.references;
  const allowances = useAllowances();
  const labels = useMemo(() => createRulesLabels(dictionary, lang, content, references), [dictionary, lang, content, references]);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [busy, setBusy] = useState<'duplicate' | 'delete' | null>(null);
  const levelUpAsked = useRef(false);
  // The record with the latest play state envelope: rekey and reshare re-encrypt every section
  const [liveRecord, setLiveRecord] = useState(record);
  // Points an open proposal of the DM shows; null until that is known, so no point appears twice or jumps
  const [asked, setAsked] = useState<ReadonlySet<string> | null>(null);
  // The owner grant of the play state comes with its first revision and is kept afterwards
  const stateKey = useRef<string | null>(record.sections.state?.wrappedKey ?? null);
  const storeState = useCallback<PlayStateWriter>(
    async (value, handle) => {
      const result = await storeSection(record.id, 'state', value, handle, identity, stateKey.current);
      stateKey.current = result.stored.wrappedKey;
      setLiveRecord((current) => ({ ...current, sections: { ...current.sections, state: result.stored } }));
      return result.handle;
    },
    [record.id, identity],
  );
  const rebase = useMemo(
    () =>
      ownRebase(record.id, identity, (stored) => {
        stateKey.current = stored.wrappedKey;
        setLiveRecord((current) => ({ ...current, sections: { ...current.sections, state: stored } }));
      }),
    [record.id, identity],
  );

  // Both are asked for while the sections are opened, so neither waits for the other
  useEffect(() => {
    if (record.campaignId) ProposalPanel.preload();
    SheetFixes.preload();
  }, [record.campaignId]);

  useEffect(() => {
    let active = true;
    // The page stores the play state itself, so its own may be newer than the one that came with the character
    setLiveRecord((current) => {
      const own = current.sections.state;
      return own && own.envelope.revision > (record.sections.state?.envelope.revision ?? 0) ? { ...record, sections: { ...record.sections, state: own } } : record;
    });
    void openAll(record, identity).then((next) => active && setOpened(next));
    return () => {
      active = false;
    };
  }, [record, identity]);

  // Outside its campaign a character levels up freely
  const inCampaign = campaign !== null && record.campaignId === campaign.id;
  const advancementRules = useMemo(
    () => (inCampaign && campaign ? { advancement: campaign.advancement, playerAdvancement: campaign.playerAdvancement } : { advancement: 'free' as const, playerAdvancement: 'none' as const }),
    [inCampaign, campaign],
  );
  // Gold and items DM roles gave or took in the campaign (inventory ledger)
  const inventory = useInventoryLedger(inCampaign && !record.rekeyRequired ? record.campaignId : null, record.id, identity, lang, 'owner', campaign?.ownerIsDm === true, campaign ? textBoardPath(campaign.publicId) : null);
  const sheet = useCampaignSheet(opened?.sheet?.build ?? null, content, inventory);
  const approvalOf = useMemo(
    () => (inCampaign && campaign ? { characterId: record.id, campaignId: campaign.id, ruleset: record.ruleset, ownerId: identity.userId, approvals } : null),
    [inCampaign, campaign, record.id, record.ruleset, identity.userId, approvals],
  );
  const openedSheet = useMemo(
    () => (opened?.sheet && opened.sheetHandle && opened.sheetPlaintext ? { value: opened.sheet, handle: opened.sheetHandle, plaintext: opened.sheetPlaintext } : null),
    [opened],
  );
  // Characters of DM roles need no approval
  const ownerIsDm = campaign?.ownerIsDm === true;
  const approval = useApprovalNeed(ownerIsDm ? null : approvalOf, openedSheet, content, identity);
  const everyChangeWaits = inCampaign && !ownerIsDm && approval?.mode === 'always';
  // A level up that stopped after the sheet left the card behind; only a sheet that counts is followed
  const sheetCounts = record.campaignId === null || (inCampaign && (ownerIsDm || approval?.settled === true));
  const cardFollow = useMemo(() => {
    if (!openedSheet || !opened?.card || !opened.cardHandle || opened.damaged || opened.rollback || !sheetCounts || !mayFollow(record)) return null;
    const { build } = openedSheet.value;
    // Only one that stayed behind needs its classes named
    if (opened.card.level === build.level) return null;
    const classes = resolveBuild(build, content).classes.map((cls) => ({ ref: cls.entry.ref, level: cls.level }));
    return { record, card: { value: opened.card, handle: opened.cardHandle }, sheet: { build, handle: openedSheet.handle }, classes, classLabel: labels.classes(classes) };
  }, [opened, openedSheet, sheetCounts, record, content, labels]);
  useCardFollow(cardFollow, openedSheet?.handle.revision ?? null, identity, onCardStored);
  // Gifts of homebrew grants the sheet owes go into the ledger (phase M6)
  useGiftBooking({
    inventory,
    build: opened?.sheet?.build ?? null,
    content,
    settled: inCampaign && (ownerIsDm || approval?.settled === true),
    lang,
    texts: t.gifts,
  });
  const advancementState = useAdvancement({
    campaignId: inCampaign && record.status === 'complete' && !record.rekeyRequired ? record.campaignId : null,
    characterId: record.id,
    ownerId: identity.userId,
    identity,
    rules: advancementRules,
    level: opened?.sheet?.build.level ?? null,
  });

  // Repair spells between characters of the campaign (phase R)
  const repairLink = useMemo(
    () => (inCampaign && record.campaignId && !record.rekeyRequired ? { campaignId: record.campaignId, characterId: record.id, identity } : null),
    [inCampaign, record.campaignId, record.id, record.rekeyRequired, identity],
  );
  const requestLink = useMemo(() => (inCampaign && record.campaignId && !record.rekeyRequired ? { campaignId: record.campaignId, characterId: record.id } : null), [inCampaign, record.campaignId, record.id, record.rekeyRequired]);
  // In a campaign the play state goes to the DM key as well, so DM roles see and manage the sheet at the table
  const stateShared = isStateShared(liveRecord);
  const sharing = useRef(false);
  useEffect(() => {
    if (!requestLink || stateShared || !liveRecord.sections.state || sharing.current) return;
    sharing.current = true;
    void ensureCampaignKeys(requestLink.campaignId, identity)
      .then((keys) => shareSection(liveRecord, PLAY_STATE_SHARE, keys, identity))
      .then(() => setLiveRecord((current) => ({ ...current, shares: [...current.shares, PLAY_STATE_SHARE] })))
      .catch(async (err: unknown) => {
        console.error('[characters] Sharing the play state with the DM roles failed:', err);
        if (!(err instanceof CharacterApiError && err.status === 409)) {
          sharing.current = false;
          return;
        }
        // Refused for good: mostly another device shared it first, and re-encrypting needs to know that
        const shares = (await fetchOwnCharacter(record.id).catch(() => null))?.shares;
        if (shares) setLiveRecord((current) => ({ ...current, shares }));
      });
  }, [requestLink, stateShared, liveRecord, identity, record.id]);

  if (!opened) {
    return (
      <p className="flex items-center justify-center py-16 text-fg-muted">
        <Icon name="loader" className="animate-spin text-accent" />
      </p>
    );
  }

  const name = opened.card?.name ?? t.card.unnamed;
  const fail = (err: unknown, fallback: string) =>
    setMessage({ tone: 'danger', text: err instanceof CharacterApiError && err.status !== 500 && err.status !== 422 ? err.message : fallback });

  const duplicate = async () => {
    setBusy('duplicate');
    setMessage(null);
    try {
      const copy = await duplicateCharacter(record, identity, (value) => formatMessage(t.card.copyName, { name: value }));
      window.location.assign(characterPath(copy.publicId));
    } catch (err) {
      fail(err, t.card.duplicateFailed);
      setBusy(null);
    }
  };

  const remove = async () => {
    setBusy('delete');
    setMessage(null);
    try {
      await deleteCharacter(record.id, opened.card?.portrait && !opened.card.portrait.shared ? [opened.card.portrait.path] : []);
      window.location.assign('/dashboard');
    } catch (err) {
      fail(err, t.card.deleteFailed);
      setBusy(null);
    }
  };

  const playable = sheet !== null && record.status === 'complete';
  // Saves a new sheet; in a campaign the owner's client adds details to the log entry the save wrote
  const saveSheet = async (current: CharacterSheetSection, next: CharacterSheetSection, handle: SectionHandle) => {
    const { logId } = await saveSectionWithLog(record.id, 'sheet', next, handle, identity);
    if (!inCampaign || !campaign) return;
    await reportSheetSave({
      campaignId: campaign.id,
      logId,
      identity,
      characterName: opened.card?.name ?? null,
      before: current,
      after: next,
      content,
      labels,
      dictionary,
      // These saves keep the level; the level-up wizard checks earned levels
      options: { ...toRulesOptions(campaign.rules), maxStartingLevel: undefined, maxLevel: next.build.level },
      conform: toConformRules(campaign.rules, false),
      allowed: allowances.points,
    });
  };
  const companionsBefore = opened.sheet?.companions ?? [];
  // A new companion always waits for a DM role (approvalNeed.ts)
  const companionWaits = inCampaign && !ownerIsDm;
  const profileHref = `${characterEditPath(record.publicId)}?step=details`;
  const companionEdit: CompanionEdit | undefined =
    opened.sheet && opened.sheetHandle && !opened.damaged && !record.rekeyRequired
      ? {
          needsApproval: companionWaits,
          save: async (next: Companion[]) => {
            const current = opened.sheet;
            const handle = opened.sheetHandle;
            if (!current || !handle) return;
            const { companions: _previous, ...rest } = current;
            await saveSheet(current, { ...rest, ...(next.length > 0 ? { companions: next } : {}) }, handle);
            const c = t.companions;
            queueToast(next.length > companionsBefore.length ? (companionWaits ? c.addedApproval : c.added) : next.length < companionsBefore.length ? c.removed : c.renamed);
            window.location.reload();
          },
        }
      : undefined;
  // Copied spells change the build: a campaign may want every new revision approved
  const spellbookEdit: SpellbookEdit | undefined =
    playable && opened.sheet && opened.sheetHandle && !opened.damaged && !record.rekeyRequired
      ? {
          build: opened.sheet.build,
          needsApproval: everyChangeWaits,
          save: async (next, message) => {
            const current = opened.sheet;
            const handle = opened.sheetHandle;
            if (!current || !handle) return;
            const { references: _previous, ...rest } = current;
            const collected = collectReferences(next, content, current.references ?? {});
            await saveSheet(current, { ...rest, build: next, ...(Object.keys(collected).length > 0 ? { references: collected } : {}) }, handle);
            if (message) queueToast(message);
            window.location.reload();
          },
        }
      : undefined;
  const build = opened.sheet?.build ?? null;
  const standing = advancementState.value?.standing;
  const earned =
    build && (advancementRules.advancement === 'free' || standing)
      ? earnedLevel({ advancement: advancementRules.advancement, xp: standing?.xp, grantedLevel: standing?.level ?? null, floor: build.level })
      : null;
  // The DM changed the campaign's rules since the character was approved (plan level-up, section 6)
  const needsConform = playable && build !== null && inCampaign && campaign !== null && !record.rekeyRequired && hasRuleConflicts(build, toConformRules(campaign.rules, false));
  // Sharing toggles are a step of the edit wizard; the header shows the approval
  // The level a character reached by playing is no open point
  const fixOptions = { ...(inCampaign && campaign ? toRulesOptions(campaign.rules) : {}), maxStartingLevel: undefined, maxLevel: earned ?? build?.level };
  const handled = record.campaignId && !record.rekeyRequired ? asked : NOTHING_ASKED;
  const needsApproval = inCampaign && campaign?.ownerIsDm !== true;
  const showApproval = inCampaign && !record.rekeyRequired && record.status === 'complete';
  const canLevelUp = playable && build !== null && !record.rekeyRequired && !needsConform && earned !== null && levelUpAvailable(build, earned);

  // Advancement: the DM's ledger in a campaign with what the member may enter, the player's own count outside a campaign
  const xpBar = (session: PlaySessionValue | null, level: number) => {
    const bar = dictionary.advancement.bar;
    if (inCampaign) {
      if (!standing) return null;
      const entry = !campaign?.ownerIsDm && <AdvancementEntry state={advancementState} rules={advancementRules} level={level} labels={dictionary.advancement} closeLabel={dictionary.ui.close} lang={lang} />;
      if (advancementRules.advancement === 'milestone') {
        return <div>{campaign?.ownerIsDm ? <LevelGrant state={advancementState} level={level} own labels={dictionary.advancement} /> : entry}</div>;
      }
      if (advancementRules.advancement !== 'xp') return null;
      // DM roles keep the XP of their own characters in the ledger, like the players' ones
      const setDmXp = campaign?.ownerIsDm
        ? (xp: number) =>
            advancementState.setXp(xp, bar.dmReason).then(
              () => showToast(bar.saved),
              (err: unknown) => {
                console.error('[advancement] Setting XP failed:', err);
                showToast(bar.failed, 'danger');
              },
            )
        : undefined;
      return (
        <div className="space-y-3">
          <XpBar xp={standing.xp} level={level} labels={bar} lang={lang} onChange={setDmXp} />
          {entry}
        </div>
      );
    }
    if (!session) return null;
    const own = session.play.state.xp;
    const setXp = (xp: number) => session.play.update({ ...session.play.state, xp });
    return (
      <div>
        {/* Without an own count the bar starts at the threshold of the sheet's level */}
        <XpBar xp={own ?? xpForLevel(level)} level={level} onChange={setXp} labels={bar} lang={lang} />
      </div>
    );
  };

  const body = (session: PlaySessionValue | null) => {
    const head = (parts?: HeadParts) => (
      <CharacterHeader
        parts={parts}
        dictionary={dictionary}
        portrait={<PortraitImage portrait={opened.card?.portrait ?? null} art={opened.card?.art} alt={formatMessage(dictionary.characters.card.portraitAlt, { name })} className="realm-sheet-head__image" />}
        name={name}
        subtitle={opened.card ? [opened.card.speciesLabel, opened.card.classLabel, formatMessage(t.card.level, { level: opened.card.level })].filter(Boolean).join(', ') : null}
        actions={
          <OwnerActions
            dictionary={dictionary}
            complete={record.status === 'complete'}
            name={name}
            editHref={characterEditPath(record.publicId)}
            checkpointsHref={characterCheckpointsPath(record.publicId)}
            onDuplicate={() => void duplicate()}
            onDelete={remove}
            busy={busy}
            damaged={opened.damaged}
          />
        }
        experience={
          playable && build ? (
            <div className="space-y-1">
              {xpBar(session, build.level)}
              {canLevelUp && (
                <LevelUpLink
                  href={characterLevelUpPath(record.publicId)}
                  onLevelUp={() => {
                    levelUpAsked.current = true;
                    window.dispatchEvent(new Event(LEVEL_UP_EVENT));
                  }}
                  dictionary={dictionary}
                />
              )}
            </div>
          ) : undefined
        }
      >
        {record.status !== 'complete' && <Tag variant="warning">{t.card.draft}</Tag>}
        {showApproval && campaign && <CampaignApproval need={approval} ownerIsDm={ownerIsDm} dictionary={dictionary} lang={lang} />}
      </CharacterHeader>
    );
    const notices = (
      <>

      {canLevelUp && build && (
        <LevelUpNotice
          characterId={record.id}
          waits={session !== null && session.fighting !== false}
          // Whoever pressed the button gets to the wizard also without the celebration
          onMissing={() => {
            if (levelUpAsked.current) window.location.assign(characterLevelUpPath(record.publicId));
          }}
          name={name}
          build={build}
          level={advancementRules.advancement === 'free' ? build.level + 1 : earned}
          earned={advancementRules.advancement === 'free' ? null : advancementRules.advancement === 'xp' ? 'xp' : 'granted'}
          href={characterLevelUpPath(record.publicId)}
          content={content}
          labels={labels}
          lang={lang}
        />
      )}
      {message && <Alert tone={message.tone}>{message.text}</Alert>}
      {playable && advancementState.value?.waits && <StandingWaits why={advancementState.value.waits} />}
      {opened.damaged && !liveRecord.handoverFrom && <Alert tone="danger">{t.card.damaged}</Alert>}
      {opened.rollback && (
        <Alert tone="warning" title={t.card.rollbackTitle} action={<a className="realm-btn realm-btn--sm" href={characterCheckpointsPath(record.publicId)}>{t.card.rollbackCheck}</a>}>
          {t.card.rollback}
        </Alert>
      )}
      {needsConform && (
        <Alert
          tone="warning"
          action={
            <a className="realm-btn realm-btn--secondary" href={characterConformPath(record.publicId)}>
              {dictionary.conform.noticeAction}
            </a>
          }
        >
          {formatMessage(dictionary.conform.notice, { name })}
        </Alert>
      )}
      {spellbookEdit && !needsConform && handled && (
        <SheetFixes
          characterId={record.id}
          build={spellbookEdit.build}
          content={content}
          options={fixOptions}
          labels={labels}
          dictionary={dictionary}
          lang={lang}
          editHref={characterEditPath(record.publicId)}
          needsApproval={needsApproval}
          handled={handled}
          save={spellbookEdit.save}
        />
      )}
      <RekeyNotice record={liveRecord} identity={identity} labels={t.campaign} handoverLabels={t.handover} />
      {record.campaignId && !record.rekeyRequired && (
        <ProposalPanel
          characterId={record.id}
          campaignId={record.campaignId}
          identity={identity}
          content={content}
          labels={labels}
          dictionary={dictionary}
          lang={lang}
          editHref={characterEditPath(record.publicId)}
          options={fixOptions}
          needsApproval={needsApproval}
          onPoints={setAsked}
          onApplied={() => window.location.reload()}
        />
      )}

      </>
    );
    return (
    <div className="space-y-6">
      <div className="realm-sheet-back flex items-center justify-between gap-3">
        <BackLink labels={dictionary.ui} fallbackName={dictionary.dashboard.title} />
        {session?.play.saving && (
          <span className="flex items-center gap-1.5 text-2xs text-fg-muted" role="status">
            <Icon name="loader" className="animate-spin" />
            {dictionary.characters.play.saving}
          </span>
        )}
      </div>

          {session && sheet ? (
            <PlayableSheet
              session={session}
              opened={opened}
              content={content}
              labels={labels}
              dictionary={dictionary}
              lang={lang}
              userId={identity.userId}
              companionEdit={companionEdit}
              profileHref={profileHref}
              spellbookEdit={spellbookEdit}
              spellsAfterRest={campaign?.spellsAfterRest}
              inventory={inventory}
              portrait={<PortraitImage portrait={opened.card?.portrait ?? null} art={opened.card?.art} alt={formatMessage(dictionary.characters.card.portraitAlt, { name })} tall />}
              name={name}
              head={head}
              afterHead={notices}
            />
          ) : (
            <SheetLayout head={head(sheet ? stillHead(sheet, labels, dictionary) : undefined)}>
              {sheet ? (
              <CharacterSheetTabs
                notices={notices}
                brief={{ name }}
                sheet={sheet}
                build={opened.sheet?.build ?? null}
                story={opened.story}
                notes={opened.sheet?.notes ?? ''}
                references={opened.sheet?.references}
                content={content}
                labels={labels}
                dictionary={dictionary}
                lang={lang}
                userId={identity.userId}
                companions={opened.sheet?.companions ?? []}
                companionEdit={companionEdit}
                profileHref={profileHref}
                inventory={inventory}
              />
              ) : (
                <>
                  {notices}
                  <section className="p-5 realm-surface">
                    <p className="text-sm text-fg-muted">{dictionary.characterWizard.preview.empty}</p>
                  </section>
                </>
              )}
            </SheetLayout>
          )}
    </div>
    );
  };

  // Every roll and cast of a character playing in a campaign goes to its dice stream
  return playable ? (
    <RollStreamProvider campaignId={requestLink?.campaignId ?? null} identity={identity} characterName={name} labels={dictionary.rollStream}>
    <RepairLinkContext.Provider value={repairLink}>
    <PlaySession
      lang={lang}
      keyVersion={record.keyVersion}
      writable={!record.rekeyRequired}
      store={storeState}
      rebase={rebase}
      userId={identity.userId}
      opened={opened}
      sheetRevision={opened.sheetHandle?.revision ?? null}
      sheet={sheet}
      content={content}
      dictionary={dictionary}
      name={name}
      dropOwnXp={inCampaign}
      encounterLink={inCampaign && record.campaignId ? { campaignId: record.campaignId, characterId: record.id, identity } : null}
      requestLink={requestLink}
      channel={`character:${record.id}`}
      fightHref={inCampaign && campaign ? `${campaignPath(campaign.publicId)}/fight` : null}
    >
      {body}
    </PlaySession>
    </RepairLinkContext.Provider>
    </RollStreamProvider>
  ) : (
    body(null)
  );
}

const LiveEdit = later(() => import('./LiveEdit'));
const GroupRest = later(() => import('../rests/GroupRest'), { start: 'idle' });
const TablePill = later(() => import('../presentation/TablePill'), { start: 'idle' });
const EDIT_TABLES = ['character_edits'] as const;
const APPROVAL_TABLES = ['character_approvals'] as const;

function CharacterPage({ lang, userId, sources, record: initialRecord, campaign, approvals: initialApprovals }: CharacterPageProps) {
  const dictionary = getTranslations(lang);
  const [approvals, setApprovals] = useState(initialApprovals);
  // What a DM role or another device of the owner changes stands here at once, without loading the page again
  const [record, reloadRecord] = useOwnRecord(initialRecord, dictionary);
  const own = useMemo(() => [{ id: record.id, publicId: record.publicId }], [record.id, record.publicId]);
  const [look, setLook] = useState(initialRecord.editWaits ? 1 : 0);
  useRealtime(record.campaignId, EDIT_TABLES, () => setLook((count) => count + 1), { throttleMs: 1500, enabled: record.campaignId !== null });
  // A change may arrive while there is no network: its code is here by then
  useEffect(() => whenIdle(LiveEdit.preload), []);

  // A DM approves while the owner looks at the page (phase F3).
  useRealtime(record.campaignId, APPROVAL_TABLES, () => {
    fetchApprovals(record.id)
      .then(setApprovals)
      .catch((err) => console.error('[characters] Reloading approvals failed:', err));
  }, { enabled: record.campaignId !== null });
  return (
    <>
    <RollLogButton userId={userId} dictionary={dictionary} lang={lang} />
    {campaign?.modules.presentation && !campaign.ownerIsDm && <TablePill lang={lang} userId={userId} campaignId={campaign.id} tableHref={`${campaignPath(campaign.publicId)}/table`} />}
    {campaign && record.status === 'complete' && <GroupRest lang={lang} userId={userId} campaignId={campaign.id} isDm={campaign.ownerIsDm ?? false} own={own} fights={campaign.modules.encounters} onSheet />}
    <IdentityGate userId={userId} labels={dictionary.identity}>
      {(identity) => (
        <EditGate record={record} identity={identity} lang={lang}>
        {record.campaignId && look > 0 && <LiveEdit characterId={record.id} campaignId={record.campaignId} identity={identity} lang={lang} look={look} sheet onChanged={reloadRecord} />}
        <CampaignRulesGate sources={sources} campaignId={record.campaignId} characterId={record.id} identity={identity} dictionary={dictionary}>
          {(content) => (
        <SheetPapersProvider campaign={campaign} characterId={record.id} identity={identity} isDm={campaign?.ownerIsDm ?? false}>
        <SheetQuestsProvider campaignId={campaign?.modules.quests ? campaign.id : null} identity={identity}>
        <View
          record={record}
          identity={identity}
          content={content}
          dictionary={dictionary}
          lang={lang}
          campaign={campaign}
          approvals={approvals}
          onCardStored={reloadRecord}
        />
        </SheetQuestsProvider>
        </SheetPapersProvider>
          )}
        </CampaignRulesGate>
        </EditGate>
      )}
    </IdentityGate>
    </>
  );
}

export default withRules(CharacterPage);
