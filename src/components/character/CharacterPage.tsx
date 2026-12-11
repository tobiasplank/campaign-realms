/**
 * Character page (/characters/<public_id>): decrypts all sections in the
 * browser and shows card, sheet and story, with edit, duplicate, delete and
 * "delete older versions". Complete characters are playable: rolls from the
 * sheet, hit points, uses, rests and Heroic Inspiration as the frame around
 * the portrait (play state in the `state` section), and the roll log button
 * at the bottom right.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import Alert from '../base/Alert';
import BackLink from '../base/BackLink';
import Button from '../base/Button';
import ConfirmButton from '../base/ConfirmButton';
import Icon from '../base/Icon';
import IdentityGate from '../identity/IdentityGate';
import { useInventoryLedger, type InventoryLedgerView } from './useInventoryLedger';
import CharacterSheetTabs from './sheet/CharacterSheetTabs';
import CoreStats from './sheet/CoreStats';
import { PortraitImage } from './wizard/StepDetails';
import RekeyNotice from './RekeyNotice';
import CampaignSharing from './CampaignSharing';
import { createRulesLabels } from './labels';
import { getTranslations, type Locale } from '../../i18n';
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../../lib/ui/format';
import type { Identity } from '../../lib/crypto/identity';
import type { ApprovalRecord, CharacterRecord } from '../../lib/characters/wire';
import { characterConformPath, characterEditPath, characterLevelUpPath, characterPath } from '../../lib/characters/paths';
import { earnedLevel, levelUpAvailable, xpForLevel } from '../../lib/rules/srd521/advancement';
import XpBar from '../play/XpBar';
import { toConformRules, toRulesOptions, type CampaignCharacterRules } from '../../lib/campaign/rules';
import { reportSheetSave } from './logReport';
import { hasRuleConflicts } from '../../lib/rules/srd521/conform';
import AdvancementPanel from './AdvancementPanel';
import { useAdvancement } from '../play/useAdvancement';
import {
  CharacterApiError,
  deleteCharacter,
  deleteOlderVersions,
  duplicateCharacter,
  openOwnSection,
  saveSectionWithLog,
  type SectionHandle,
  type SectionValues,
} from '../../lib/characters/client';
import type { Companion } from '../../lib/rules/srd521/companions';
import type { CompanionEdit } from './sheet/CompanionsTab';
import type { SpellbookEdit } from './sheet/CopySpell';
import { collectReferences } from '../../lib/rules/srd521/references';
import type { ContentSource, RulesContent } from '../../lib/rules/srd521/content';
import CampaignRulesGate from './CampaignRulesGate';
import ProposalPanel from './ProposalPanel';
import { deriveCharacterSheet } from '../../lib/rules/srd521/derive';
import { resolveBuild } from '../../lib/rules/srd521/choices';
import { queueToast, showToast } from '../../lib/ui/toast';
import { useRealtime } from '../../lib/realtime/useRealtime';
import type { CharacterSheet } from '../../lib/rules/srd521/types';
import type { CharacterSheetSection } from '../../lib/rules/srd521/parse';
import type { StoredSection } from '../../lib/characters/wire';
import { emptyPlayState, isDead, isDying, keepCompanions, normalizePlayState, playLimits, setCondition, setExhaustion, withoutOwnXp, type CharacterPlayState } from '../../lib/play/state';
import { activeConditions, speedWithConditions } from '../../lib/play/conditions';
import InspirationPortrait from '../play/InspirationPortrait';
import PlayPanel, { RollModeSwitch } from '../play/PlayPanel';
import RestChoicesPanel from '../play/RestChoicesPanel';
import { restSwapSlots, withRestChoices } from '../../lib/rules/srd521/restChoices';
import type { RestKind } from '../../lib/srd/schema';
import RollLogButton from '../play/RollLogButton';
import ConditionsBar from '../play/ConditionsBar';
import { usePlayState, type PlayStateStore } from '../play/usePlayState';
import { useRoller, type Roller, type RollConditions } from '../play/useRoller';
import type { PlayLimits } from '../../lib/play/state';
import type { RulesLabels } from './labels';

interface CharacterPageProps {
  lang: Locale;
  userId: string;
  sources: ContentSource[];
  record: CharacterRecord;
  revisionCount: number;
  /** The character's campaign, when it plays in one, with how it advances characters */
  campaign: ({ id: string; title: string; rules: CampaignCharacterRules } & Pick<CampaignCharacterRules, 'advancement' | 'playerAdvancement'>) | null;
  approvals: ApprovalRecord[];
}

interface Opened {
  card: SectionValues['card'] | null;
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

/** Play state, limits, active conditions and roller of a complete character */
interface PlaySessionValue {
  play: PlayStateStore;
  /** The sheet at the table: the approved build with the choices changed after Long Rests */
  sheet: CharacterSheet;
  /** The build has choices the rules let change after a short or long rest */
  restSwaps: Record<RestKind, boolean>;
  limits: PlayLimits;
  roller: Roller;
  conditions: RollConditions;
}

/**
 * Holds the play state once the sections are open, for the header (Heroic
 * Inspiration on the portrait) and the play panel below it.
 */
function PlaySession({
  record,
  identity,
  opened,
  sheet,
  content,
  dictionary,
  name,
  onStored,
  dropOwnXp,
  children,
}: {
  /** The character plays in a campaign: its own XP lapse (plan section 12.2) */
  dropOwnXp: boolean;
  record: CharacterRecord;
  identity: Identity;
  opened: Opened;
  sheet: CharacterSheet;
  content: RulesContent;
  dictionary: TranslationDictionary;
  name: string;
  onStored: (stored: StoredSection) => void;
  children: (session: PlaySessionValue) => ReactNode;
}) {
  const limits = useMemo(() => playLimits(sheet, content), [sheet, content]);
  const play = usePlayState({
    record,
    identity,
    // Play state of companions no longer on the sheet is dropped with the next save
    initial: keepCompanions(normalizePlayState(opened.state?.value ?? emptyPlayState(), limits), (opened.sheet?.companions ?? []).map((companion) => companion.id)),
    handle: opened.state?.handle ?? null,
    limits,
    // A damaged section can't be replaced (its key grant stays); a pending rekey changes the key version
    enabled: !opened.stateDamaged && !record.rekeyRequired,
    onStored,
  });
  const { state, update } = play;
  const zeroHp = isDying(state, limits);
  const conditions = useMemo(
    () => ({ active: activeConditions(state.conditions ?? [], state.exhaustion ?? 0, zeroHp), exhaustion: state.exhaustion ?? 0 }),
    [state.conditions, state.exhaustion, zeroHp],
  );
  const roller = useRoller(identity.userId, name, dictionary, conditions);
  useEffect(() => {
    if (dropOwnXp && state.xp !== undefined && !opened.stateDamaged && !record.rekeyRequired) update(withoutOwnXp(state));
  }, [dropOwnXp, state, update, opened.stateDamaged, record.rekeyRequired]);
  const build = opened.sheet?.build ?? null;
  // Limits stay on the approved sheet; only the picks (spells, masteries) follow the rest choices
  const playSheet = useMemo(() => {
    if (!build || !state.restChoices) return sheet;
    const effective = withRestChoices(build, state.restChoices, content);
    return effective === build ? sheet : deriveCharacterSheet(effective, content);
  }, [build, state.restChoices, content, sheet]);
  const restSwaps = useMemo(() => {
    const resolved = build ? resolveBuild(build, content) : null;
    return { short: resolved ? restSwapSlots(resolved, content, 'short').length > 0 : false, long: resolved ? restSwapSlots(resolved, content, 'long').length > 0 : false };
  }, [build, content]);
  return <>{children({ play, sheet: playSheet, restSwaps, limits, roller, conditions })}</>;
}

/** Hit points with the core values above the clickable sheet tabs */
function PlayableSheet({
  session,
  opened,
  content,
  labels,
  dictionary,
  lang,
  userId,
  companionEdit,
  spellbookEdit,
  inventory,
}: {
  companionEdit?: CompanionEdit;
  spellbookEdit?: SpellbookEdit;
  inventory: InventoryLedgerView | null;
  session: PlaySessionValue;
  opened: Opened;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  lang: Locale;
  userId: string;
}) {
  const t = dictionary.characters.play;
  const { play, limits, roller, conditions, restSwaps } = session;
  const sheet = session.sheet;
  const [restOpen, setRestOpen] = useState<RestKind | null>(null);
  const [restCount, setRestCount] = useState(0);
  const openRest = (rest: RestKind) => {
    setRestOpen(rest);
    setRestCount((count) => count + 1);
  };
  const build = opened.sheet?.build ?? null;
  const playProps = { state: play.state, limits, onChange: play.update };
  const speed = speedWithConditions(sheet.speed, conditions.active, conditions.exhaustion);
  return (
    <>
      {opened.stateDamaged && <Alert tone="warning">{t.stateDamaged}</Alert>}
      {play.failed && <Alert tone="danger">{t.saveFailed}</Alert>}
      <PlayPanel
        state={play.state}
        limits={limits}
        onChange={play.update}
        roller={roller}
        dictionary={dictionary}
        className="realm-sheet-header"
        onLongRest={restSwaps.long ? () => openRest('long') : undefined}
        onShortRest={restSwaps.short ? () => openRest('short') : undefined}
        stats={<CoreStats sheet={sheet} labels={labels} dictionary={dictionary} roller={roller} speed={speed} />}
        conditions={
          <ConditionsBar
            set={play.state.conditions ?? []}
            onSet={(condition, on) => play.update(setCondition(play.state, condition, on))}
            exhaustion={{ level: play.state.exhaustion ?? 0, onChange: (level) => play.update(setExhaustion(play.state, level)) }}
            active={conditions.active}
            dictionary={dictionary}
            disabled={isDead(play.state)}
          />
        }
      />
      {restOpen && build && (
        // A new rest starts a new panel: its limits count from the picks at that rest
        <RestChoicesPanel key={`${restOpen}-${restCount}`} rest={restOpen} build={build} state={play.state} onChange={play.update} onClose={() => setRestOpen(null)} content={content} labels={labels} dictionary={dictionary} />
      )}
      <CharacterSheetTabs
        sheet={sheet}
        build={build}
        story={opened.story}
        notes={opened.sheet?.notes ?? ''}
        references={opened.sheet?.references}
        content={content}
        labels={labels}
        dictionary={dictionary}
        lang={lang}
        userId={userId}
        roller={roller}
        play={playProps}
        toolbar={<RollModeSwitch roller={roller} dictionary={dictionary} />}
        companions={opened.sheet?.companions ?? []}
        companionEdit={companionEdit}
        spellbookEdit={spellbookEdit}
        inventory={inventory}
      />
    </>
  );
}

function View({
  record,
  identity,
  content,
  dictionary,
  lang,
  revisionCount,
  campaign,
  approvals,
}: {
  campaign: CharacterPageProps['campaign'];
  approvals: ApprovalRecord[];
  record: CharacterRecord;
  identity: Identity;
  content: RulesContent;
  dictionary: TranslationDictionary;
  lang: Locale;
  revisionCount: number;
}) {
  const t = dictionary.characters;
  const [opened, setOpened] = useState<Opened | null>(null);
  const references = opened?.sheet?.references;
  const labels = useMemo(() => createRulesLabels(dictionary, lang, content, references), [dictionary, lang, content, references]);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [busy, setBusy] = useState<'duplicate' | 'delete' | 'versions' | null>(null);
  const [versions, setVersions] = useState(revisionCount);
  // The record with the latest play state envelope: rekey and reshare re-encrypt every section
  const [liveRecord, setLiveRecord] = useState(record);
  const onStored = useCallback((stored: StoredSection) => setLiveRecord((current) => ({ ...current, sections: { ...current.sections, state: stored } })), []);

  useEffect(() => {
    setLiveRecord(record);
    void openAll(record, identity).then(setOpened);
  }, [record, identity]);

  const sheet = useMemo(() => (opened?.sheet ? deriveCharacterSheet(opened.sheet.build, content) : null), [opened, content]);
  // Outside its campaign a character levels up freely
  const inCampaign = campaign !== null && record.campaignId === campaign.id;
  const advancementRules = useMemo(
    () => (inCampaign && campaign ? { advancement: campaign.advancement, playerAdvancement: campaign.playerAdvancement } : { advancement: 'free' as const, playerAdvancement: 'none' as const }),
    [inCampaign, campaign],
  );
  // Gold and items DM roles gave or took in the campaign (inventory ledger)
  const inventory = useInventoryLedger(inCampaign && !record.rekeyRequired ? record.campaignId : null, record.id, identity, lang);
  const advancementState = useAdvancement({
    campaignId: inCampaign && record.status === 'complete' && !record.rekeyRequired ? record.campaignId : null,
    characterId: record.id,
    ownerId: identity.userId,
    identity,
    rules: advancementRules,
    level: opened?.sheet?.build.level ?? null,
  });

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
      await deleteCharacter(record.id, opened.card?.portrait ? [opened.card.portrait.path] : []);
      window.location.assign('/dashboard');
    } catch (err) {
      fail(err, t.card.deleteFailed);
      setBusy(null);
    }
  };

  const removeVersions = async () => {
    setBusy('versions');
    setMessage(null);
    try {
      await deleteOlderVersions(record.id);
      setVersions(0);
      showToast(t.view.versionsDeleted);
    } catch (err) {
      fail(err, t.view.versionsFailed);
    } finally {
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
    });
  };
  const companionsBefore = opened.sheet?.companions ?? [];
  // Companions change the sheet: in a campaign the DM approves the new revision
  const companionEdit: CompanionEdit | undefined =
    opened.sheet && opened.sheetHandle && !opened.damaged && !record.rekeyRequired
      ? {
          needsApproval: inCampaign,
          save: async (next: Companion[]) => {
            const current = opened.sheet;
            const handle = opened.sheetHandle;
            if (!current || !handle) return;
            const { companions: _previous, ...rest } = current;
            await saveSheet(current, { ...rest, ...(next.length > 0 ? { companions: next } : {}) }, handle);
            const c = t.companions;
            queueToast(next.length > companionsBefore.length ? (inCampaign ? c.addedApproval : c.added) : next.length < companionsBefore.length ? c.removed : c.renamed);
            window.location.reload();
          },
        }
      : undefined;
  // Copied spells change the build: in a campaign the DM approves the new revision
  const spellbookEdit: SpellbookEdit | undefined =
    playable && opened.sheet && opened.sheetHandle && !opened.damaged && !record.rekeyRequired
      ? {
          build: opened.sheet.build,
          needsApproval: inCampaign,
          save: async (next, message) => {
            const current = opened.sheet;
            const handle = opened.sheetHandle;
            if (!current || !handle) return;
            const { references: _previous, ...rest } = current;
            const collected = collectReferences(next, content, current.references ?? {});
            await saveSheet(current, { ...rest, build: next, ...(Object.keys(collected).length > 0 ? { references: collected } : {}) }, handle);
            queueToast(message);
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
  const showAdvancement = playable && build !== null && inCampaign && !record.rekeyRequired;
  const showSharing = inCampaign && !record.rekeyRequired;
  const canLevelUp = playable && build !== null && !record.rekeyRequired && !needsConform && earned !== null && levelUpAvailable(build, earned);

  // XP bar: the DM's ledger in an XP campaign, the player's own count outside a campaign
  const xpBar = (session: PlaySessionValue | null, level: number) => {
    const bar = dictionary.advancement.bar;
    if (inCampaign) {
      if (advancementRules.advancement !== 'xp' || !standing) return null;
      return (
        <div className="pt-2 max-w-md">
          <XpBar xp={standing.xp} level={level} labels={bar} lang={lang} />
        </div>
      );
    }
    if (!session) return null;
    const own = session.play.state.xp;
    const setXp = (xp: number) => session.play.update({ ...session.play.state, xp });
    return (
      <div className="pt-2 max-w-md">
        {/* Without an own count the bar starts at the threshold of the sheet's level */}
        <XpBar xp={own ?? xpForLevel(level)} level={level} onChange={setXp} labels={bar} lang={lang} />
      </div>
    );
  };

  const body = (session: PlaySessionValue | null) => {
    const portrait = (
      <PortraitImage portrait={opened.card?.portrait ?? null} alt={formatMessage(dictionary.characterWizard.detailsStep.portraitAlt, { name })} className="w-24 h-24 shrink-0" />
    );
    return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <BackLink labels={dictionary.ui} fallbackName={dictionary.dashboard.title} />
        {session?.play.saving && (
          <span className="flex items-center gap-1.5 text-2xs text-fg-muted" role="status">
            <Icon name="loader" className="animate-spin" />
            {dictionary.characters.play.saving}
          </span>
        )}
      </div>

      <header className="flex flex-col sm:flex-row sm:items-center gap-5 p-5 rounded-xl border border-line bg-surface">
        {session ? (
          <InspirationPortrait
            active={session.play.state.inspiration}
            onChange={(inspiration) => session.play.update({ ...session.play.state, inspiration })}
            labels={dictionary.characters.play}
          >
            {portrait}
          </InspirationPortrait>
        ) : (
          portrait
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <h1 className="font-serif text-2xl font-bold text-heading truncate">{name}</h1>
          {opened.card && (
            <p className="text-sm text-fg-muted">
              {[opened.card.speciesLabel, opened.card.classLabel, formatMessage(t.card.level, { level: opened.card.level })].filter(Boolean).join(' · ')}
            </p>
          )}
          {record.status !== 'complete' && (
            <span className="inline-block text-2xs px-2 py-0.5 rounded border border-warning-line text-warning bg-warning-surface">{t.card.draft}</span>
          )}
          {playable && build && xpBar(session, build.level)}
        </div>
        <div className="flex flex-wrap gap-2">
          {canLevelUp && (
            <a className="realm-btn realm-btn--primary realm-btn--sm" href={characterLevelUpPath(record.publicId)}>
              <Icon name="level-up" />
              {t.card.levelUp}
            </a>
          )}
          <a className={`realm-btn realm-btn--${record.status === 'complete' ? 'secondary' : 'primary'} realm-btn--sm`} href={characterEditPath(record.publicId)}>
            <Icon name="pencil" />
            {record.status === 'complete' ? t.card.edit : t.card.continueEditing}
          </a>
          <Button variant="secondary" size="sm" icon="files" busy={busy === 'duplicate'} disabled={busy !== null || opened.damaged} onClick={() => void duplicate()}>
            {busy === 'duplicate' ? t.card.duplicating : t.card.duplicate}
          </Button>
          <ConfirmButton variant="ghost" size="sm" icon="trash" confirmLabel={t.card.deleteConfirm} busy={busy === 'delete'} disabled={busy !== null} onConfirm={remove}>
            {t.card.delete}
          </ConfirmButton>
        </div>
      </header>

      {message && <Alert tone={message.tone}>{message.text}</Alert>}
      {opened.damaged && <Alert tone="danger">{t.card.damaged}</Alert>}
      {opened.rollback && <Alert tone="warning">{t.card.rollback}</Alert>}
      {needsConform && (
        <Alert tone="warning">
          <span className="flex flex-wrap items-center justify-between gap-3">
            <span>{formatMessage(dictionary.conform.notice, { name })}</span>
            <a className="realm-btn realm-btn--secondary realm-btn--sm" href={characterConformPath(record.publicId)}>
              {dictionary.conform.noticeAction}
            </a>
          </span>
        </Alert>
      )}
      <RekeyNotice record={liveRecord} identity={identity} labels={t.campaign} />
      {record.campaignId && !record.rekeyRequired && (
        <ProposalPanel
          characterId={record.id}
          campaignId={record.campaignId}
          identity={identity}
          content={content}
          labels={labels}
          dictionary={dictionary}
          lang={lang}
          onApplied={() => window.location.reload()}
        />
      )}

      {versions > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl border border-line-subtle bg-surface-sunken/40 text-xs text-fg-muted">
          <span className="flex items-center gap-2">
            <Icon name="hard-drive" />
            {formatMessage(t.view.versions, { count: versions })}
          </span>
          <ConfirmButton variant="ghost" size="sm" icon="trash" confirmLabel={t.view.deleteVersionsConfirm} busy={busy === 'versions'} disabled={busy !== null} onConfirm={removeVersions}>
            {t.view.deleteVersions}
          </ConfirmButton>
        </div>
      )}

      <div className={`grid gap-6${showAdvancement || showSharing ? ' lg:grid-cols-[2fr_1fr]' : ''}`}>
        <div className="space-y-6 min-w-0">
          {session && sheet ? (
            <PlayableSheet session={session} opened={opened} content={content} labels={labels} dictionary={dictionary} lang={lang} userId={identity.userId} companionEdit={companionEdit} spellbookEdit={spellbookEdit} inventory={inventory} />
          ) : sheet ? (
            <>
              <div className="flex flex-wrap items-stretch gap-2">
                <CoreStats sheet={sheet} labels={labels} dictionary={dictionary} />
              </div>
              <CharacterSheetTabs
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
                inventory={inventory}
              />
            </>
          ) : (
            <section className="p-5 rounded-xl border border-line bg-surface">
              <p className="text-sm text-fg-muted">{dictionary.characterWizard.preview.empty}</p>
            </section>
          )}
        </div>
        <aside className="space-y-6">
          {showAdvancement && build && (
            <AdvancementPanel state={advancementState} rules={advancementRules} level={build.level} dictionary={dictionary} lang={lang} />
          )}
          {showSharing && campaign && (
            <CampaignSharing
              record={liveRecord}
              identity={identity}
              campaign={campaign}
              approvals={approvals}
              sheetPlaintext={opened.sheetPlaintext}
              dictionary={dictionary}
              lang={lang}
            />
          )}
        </aside>
      </div>
    </div>
    );
  };

  return playable ? (
    <PlaySession record={record} identity={identity} opened={opened} sheet={sheet} content={content} dictionary={dictionary} name={name} onStored={onStored} dropOwnXp={inCampaign}>
      {body}
    </PlaySession>
  ) : (
    body(null)
  );
}

const APPROVAL_TABLES = ['character_approvals'] as const;

export default function CharacterPage({ lang, userId, sources, record, revisionCount, campaign, approvals: initialApprovals }: CharacterPageProps) {
  const dictionary = getTranslations(lang);
  const [approvals, setApprovals] = useState(initialApprovals);

  // A DM approves while the owner looks at the page (phase F3).
  useRealtime(record.campaignId, APPROVAL_TABLES, () => {
    fetch(`/api/characters/${record.id}/approvals`)
      .then((response) => (response.ok ? (response.json() as Promise<{ success: boolean; approvals: ApprovalRecord[] }>) : null))
      .then((body) => body?.success && setApprovals(body.approvals))
      .catch((err) => console.error('[characters] Reloading approvals failed:', err));
  }, { enabled: record.campaignId !== null });
  return (
    <>
    <RollLogButton userId={userId} dictionary={dictionary} lang={lang} />
    <IdentityGate userId={userId} labels={dictionary.identity}>
      {(identity) => (
        <CampaignRulesGate sources={sources} campaignId={record.campaignId} characterId={record.id} identity={identity} dictionary={dictionary}>
          {(content) => (
        <View
          record={record}
          identity={identity}
          content={content}
          dictionary={dictionary}
          lang={lang}
          revisionCount={revisionCount}
          campaign={campaign}
          approvals={approvals}
        />
          )}
        </CampaignRulesGate>
      )}
    </IdentityGate>
    </>
  );
}
