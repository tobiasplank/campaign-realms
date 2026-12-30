/**
 * Review of a character by members of its campaign; its owner is sent to
 * their own page by the server
 * (/campaigns/<id>/characters/<id>, plan section 6.5).
 *
 * The browser opens the sections through the campaign grants, checks the
 * sheet with the rules engine and shows what changed since the last
 * approval. DM roles approve the current revision with their signature.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { withRules } from '../base/withRules';
import Alert from '../base/Alert';
import Button from '../base/Button';
import ActionMenu, { type ActionMenuItem } from '../base/ActionMenu';
import ConfirmButton from '../base/ConfirmButton';
import { useConfirmation } from '../base/ConfirmBar';
import Icon from '../base/Icon';
import BackLink from '../base/BackLink';
import IdentityGate from '../identity/IdentityGate';
import CharacterSheetTabs from './sheet/CharacterSheetTabs';
import { SheetPapersProvider } from '../documents/SheetPapers';
import type { CampaignModules } from '../../types/database.types';
import { stillHead } from './sheet/CoreStats';
import { useInventoryLedger } from './useInventoryLedger';
import { useCampaignSheet } from './useCampaignSheet';
import { useDmChanges } from './useDmChanges';
import { useReviewRecord, type ReviewRecord } from './useReviewRecord';
import SheetClosed from './SheetClosed';
import LevelGrant from '../play/LevelGrant';
import XpBar from '../play/XpBar';
import { PlaySession, PlayableSheet, type PlaySessionValue } from '../play/PlayableSheet';
import { useAdvancement } from '../play/useAdvancement';
import { envelopeFor, fetchPlayOutcomes, postPlayRequest, sendPlayRequest, type RollAsk } from '../../lib/play/requests';
import type { ChangeSender } from '../../lib/play/sendChange';
import { CharacterHeader, OwnerActions, type HeadParts } from './CharacterHeader';
import SheetLayout from './SheetLayout';
import Tag from '../base/Tag';
import { ApprovalLine, NoApprovalNeeded } from './CampaignSharing';
import PortraitImage from './PortraitImage';
import { createRulesLabels, trainingKindLabel, trainingLabel, type RulesLabels } from './labels';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/characterWizard';
import '../../i18n/parts/characters';
import '../../i18n/parts/identity';
import '../../i18n/parts/players';
import '../../i18n/parts/advancement';
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../../lib/ui/format';
import { watchCockpitCover } from '../../lib/ui/cockpit';
import { dismissToast, queueToast, showLastingToast, showToast } from '../../lib/ui/toast';
import { hasTypedText } from '../../lib/ui/unsavedText';
import type { Identity } from '../../lib/crypto/identity';
import type { ContentKind } from '../../lib/srd/content';
import { ensureCampaignKeys } from '../../lib/campaign/keys';
import { campaignPath } from '../../lib/campaign/invites';
import { campaignCharacterEditPath, characterPath } from '../../lib/characters/paths';
import { CharacterApiError, releaseCharacter, type OpenResult } from '../../lib/characters/client';
import {
  approvalDiff,
  approvalTarget,
  approveCharacter,
  openGrantedSection,
} from '../../lib/characters/sharing';
import { deniedSheet, type DeniedSheet } from '../../lib/characters/deniedSheet';
import { closedSheet, type ClosedSheet } from '../../lib/characters/sheetAccess';
import type { CampaignCharacterRecord } from '../../lib/characters/wire';
import { onCampaignKeysChanged } from '../../lib/realtime/events';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { refKey, type ContentSource, type RulesContent } from '../../lib/rules/srd521/content';
import CampaignRulesGate from './CampaignRulesGate';
import { useAllowances } from './useAllowances';
import { allowanceOf, splitProblems } from '../../lib/characters/allowances';
import { changeAllowance } from '../../lib/characters/allowanceStore';
import { CHARACTER_OPTION_KINDS } from '../../lib/campaignContent/characterContent';
import { resolveBuild, type ResolvedBuild } from '../../lib/rules/srd521/choices';
import { characterProblems, type Problem } from '../../lib/rules/srd521/problems';
import { MAX_LEVEL } from '../../lib/rules/srd521/levels';
import type { Issue } from '../../lib/rules/srd521/types';
import { hasRolls, loadRollProofs, rollIssues } from '../../lib/characters/rollProof';
import { validateResolved } from '../../lib/rules/srd521/validate';
import { checkedLevel } from '../../lib/characters/approvalNeed';
import { useApprovalNeed } from './useApprovalNeed';
import { approvalRequiredPicks } from '../../lib/campaignContent/characterContent';
import { toRulesOptions, type CampaignCharacterRules } from '../../lib/campaign/rules';
import type { SheetChange } from '../../lib/rules/srd521/diff';
import DetailDrawer from '../base/DetailDrawer';
import { useCreatureNames } from './sheet/useCreatureNames';
import { later } from '../base/Later';
import '../../styles/sheet.css';

// Loaded when they are shown (fix plan S8); most sheets have no open points
const RulePoints = later(() => import('./RulePoints'), { spinner: true });
// DM roles only; both ask the server first, so nothing on the page waits for them
const RestUntaken = later(() => import('../rests/RestUntaken'));
const EditWaiting = later(() => import('./EditWaiting'));
const ProposalNotice = later(() => import('./ProposalNotice'));
const AssignCompanion = later(() => import('./AssignCompanion'), { spinner: true });

interface CharacterReviewProps {
  lang: Locale;
  userId: string;
  sources: ContentSource[];
  record: CampaignCharacterRecord;
  campaignPublicId: string;
  modules: CampaignModules;
  isDm: boolean;
  /** The owner is a DM role: their characters need no approval */
  ownerIsDm: boolean;
  /** The campaign's rules for characters (plan section 6.5) */
  rules: CampaignCharacterRules;
  /** The campaign lets the character's player change prepared spells only after a rest */
  spellsAfterRest: boolean;
}

type Section<S extends 'card' | 'sheet' | 'story' | 'state'> = OpenResult<S, 'missing' | 'damaged' | 'locked'>;

interface Opened {
  card: Section<'card'>;
  sheet: Section<'sheet'>;
  story: Section<'story'>;
  /** Play state, for DM roles once the owner granted it */
  state: Section<'state'>;
  outcomes: ReviewRecord['outcomes'];
  /** Why the sheet is not open; null when it is */
  closed: ClosedSheet | null;
}

const KEY_TABLES = ['campaign_keys'] as const;
/** Hints of the rules check a DM role reads before approving */
const HINTS: ReadonlySet<string> = new Set(['abilities.manual', 'abilities.roll-unproven', 'hit-points.roll-unproven']);

const SRD_REF = /^srd:([a-z-]+):/;

/** Display text of a changed value: content names, rules vocabulary, or the raw key */
function valueLabel(
  value: string,
  slotId: string | null,
  resolved: ResolvedBuild,
  labels: RulesLabels,
  dictionary: TranslationDictionary,
  content: RulesContent,
): string {
  const slot = slotId ? resolved.slots.find((candidate) => candidate.id === slotId) : undefined;
  if (slot) return labels.pick(slot, value, resolved);
  const kind = SRD_REF.exec(value)?.[1];
  if (kind) return labels.entry(kind as ContentKind, value);
  if (value.startsWith('campaign:')) {
    // Campaign references carry no kind: the entry of whichever kind has this id
    const found = CHARACTER_OPTION_KINDS.find((candidate) => content.get(candidate, value));
    return found ? labels.entry(found, value) : refKey(value);
  }
  const rules = dictionary.rules as unknown as Record<string, Record<string, string>>;
  return rules.skills[value] ?? rules.abilities[value] ?? rules.sizes[value] ?? value;
}

type Change = { before: string; after: string } | { text: string };

function ChangeList({
  changes,
  resolved,
  labels,
  dictionary,
  content,
  creatureName,
}: {
  changes: SheetChange[];
  resolved: ResolvedBuild;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  content: RulesContent;
  creatureName: (creature: string) => string;
}) {
  const t = dictionary.characters.review;
  const fields = t.fields;
  const none = (value: string | number | null) => (value === null || value === '' ? t.none : String(value));
  const entry = (kind: ContentKind, value: string | null) => (value ? labels.entry(kind, value) : t.none);
  const methods = dictionary.characterWizard.abilitiesStep.methods;
  const pair = (before: string | number, after: string | number): Change => ({ before: String(before), after: String(after) });

  const rows = changes.map((change): [string, Change] => {
    switch (change.field) {
      case 'level':
        return [fields.level, pair(change.before, change.after)];
      case 'class':
      case 'background':
      case 'species':
        return [fields[change.field], pair(entry(change.field, change.before), entry(change.field, change.after))];
      case 'multiclass':
        return [formatMessage(fields.multiclass, { class: labels.entry('class', change.class) }), pair(change.before, change.after)];
      case 'abilityMethod':
        return [fields.abilityMethod, pair(change.before ? methods[change.before] : t.none, change.after ? methods[change.after] : t.none)];
      case 'finalScores':
        return [fields.finalScores, pair(change.before ? t.finalScores.on : t.finalScores.off, change.after ? t.finalScores.on : t.finalScores.off)];
      case 'ability':
        return [formatMessage(fields.ability, { ability: labels.ability(change.ability) }), pair(none(change.before), none(change.after))];
      case 'backgroundBonus':
        return [formatMessage(fields.backgroundBonus, { ability: labels.abilityShort(change.ability) }), pair(labels.modifier(change.before), labels.modifier(change.after))];
      case 'choice': {
        const slot = resolved.slots.find((candidate) => candidate.id === change.slot);
        const name = slot ? labels.slotTitle(slot) : change.slot;
        const show = (values: string[]) => values.map((value) => valueLabel(value, change.slot, resolved, labels, dictionary, content)).join(', ');
        const parts = [];
        if (change.added.length) parts.push(formatMessage(t.added, { values: show(change.added) }));
        if (change.removed.length) parts.push(formatMessage(t.removed, { values: show(change.removed) }));
        return [formatMessage(fields.choice, { slot: name }), { text: parts.join('; ') }];
      }
      case 'hitPoints':
        return [fields.hitPoints, pair(change.before.join(', ') || t.none, change.after.join(', ') || t.none)];
      case 'alignment':
        return [
          fields.alignment,
          pair(change.before ? dictionary.rules.alignments[change.before] : t.none, change.after ? dictionary.rules.alignments[change.after] : t.none),
        ];
      case 'training': {
        const show = (refs: string[]) => refs.map((ref) => trainingLabel(change.kind, ref, labels, dictionary)).join(', ');
        const parts = [...(change.added.length ? [formatMessage(t.added, { values: show(change.added) })] : []), ...(change.removed.length ? [formatMessage(t.removed, { values: show(change.removed) })] : [])];
        return [`${dictionary.characters.trainingFromDm}: ${trainingKindLabel(change.kind, dictionary)}`, { text: parts.join('; ') }];
      }
      case 'purchase':
        return [formatMessage(fields.purchase, { item: labels.entry('item', change.item) }), pair(change.before, change.after)];
      case 'notes':
        return [fields.notes, { text: '' }];
      case 'companion': {
        const creature = creatureName(change.creature);
        if (change.before === null) return [fields.companion, { text: formatMessage(t.added, { values: `${change.after} (${creature})` }) }];
        if (change.after === null) return [fields.companion, { text: formatMessage(t.removed, { values: `${change.before} (${creature})` }) }];
        return [`${fields.companion} (${creature})`, pair(change.before, change.after)];
      }
    }
  });

  return (
    <dl className="divide-y divide-line-subtle">
      {rows.map(([label, value], index) => (
        <div key={index} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2">
          <dt className="text-xs font-semibold text-fg-secondary">{label}</dt>
          <dd className="flex items-center gap-1.5 text-xs text-fg-muted">
            {'text' in value ? (
              value.text
            ) : (
              <>
                {value.before}
                <Icon name="arrow-right" />
                {value.after}
              </>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Review({
  record,
  identity,
  content,
  dictionary,
  lang,
  campaignPublicId,
  isDm,
  ownerIsDm,
  spellsAfterRest,
  rules: pageRules,
  outcomes,
  confirmed,
  reloadFailed,
  openChanges,
  reload,
}: Omit<CharacterReviewProps, 'userId' | 'sources'> & Pick<ReviewRecord, 'outcomes' | 'confirmed'> & { reloadFailed: boolean; openChanges: { current: () => string[] }; reload: () => void; identity: Identity; content: RulesContent; dictionary: TranslationDictionary }) {
  const t = dictionary.characters.review;
  const target = useMemo(() => approvalTarget(record), [record]);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [failed, setFailed] = useState(false);
  const [run, setRun] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const keys = await ensureCampaignKeys(record.campaignId, identity);
        const ownerKeys = record.owner.signingKeys;
        const [card, sheet, story, state] = await Promise.all([
          openGrantedSection(record.id, 'card', record.sections.card, ownerKeys, keys),
          openGrantedSection(record.id, 'sheet', record.sections.sheet, ownerKeys, keys),
          openGrantedSection(record.id, 'story', record.sections.story, ownerKeys, keys),
          openGrantedSection(record.id, 'state', record.sections.state, ownerKeys, keys),
        ]);
        if (!active) return;
        setOpened({ card, sheet, story, state, outcomes, closed: sheet.ok ? null : closedSheet(sheet.reason, record.sections.sheet, keys, confirmed) });
        setFailed(false);
      } catch (err) {
        console.error('[characters] Opening the character failed:', err);
        if (active) setFailed(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [record, outcomes, confirmed, identity, run]);
  const closed = opened?.closed ?? null;
  // The key arrives while the page is open
  const again = useCallback(() => setRun((count) => count + 1), []);
  useRealtime(record.campaignId, KEY_TABLES, again, { enabled: closed !== null });
  useEffect(() => onCampaignKeysChanged(record.campaignId, again), [record.campaignId, again]);
  useEffect(() => {
    if (closed === 'unsure') reload();
  }, [closed, reload]);
  const retry = () => {
    setFailed(false);
    again();
    if (closed !== null) reload();
  };

  const openedSheet = opened?.sheet.ok ? opened.sheet : null;
  const sheetValue = openedSheet?.value ?? null;
  const approval = useApprovalNeed(target, openedSheet, content, identity);
  // The page's rules are those from when it was opened
  const rules = approval?.rules ?? pageRules;
  /** null: no earlier approval or no comparable snapshot */
  const [changes, setChanges] = useState<SheetChange[] | null>(null);
  useEffect(() => {
    if (!openedSheet || approval?.state.kind !== 'changed') return;
    let active = true;
    void approvalDiff(target, approval.state.approval, openedSheet.handle, openedSheet.value).then((next) => active && setChanges(next));
    return () => {
      active = false;
    };
  }, [target, openedSheet, approval]);
  const labels = useMemo(() => createRulesLabels(dictionary, lang, content, sheetValue?.references), [dictionary, lang, content, sheetValue]);
  // DM roles see the holdings (inventory ledger) and the play state, and manage them like the owner
  const playable = isDm && record.status === 'complete';
  const inventory = useInventoryLedger(playable ? record.campaignId : null, record.id, identity, lang, 'dm');
  const derived = useCampaignSheet(sheetValue?.build ?? null, content, playable ? inventory : null);
  const stateOpened = useMemo(() => (playable && opened?.state.ok ? { value: opened.state.value, handle: opened.state.handle, outcomes: opened.outcomes } : null), [playable, opened]);
  const stateKey = stateOpened?.handle ?? null;
  const ownerName = record.owner.name;
  // What DM roles change on the sheet goes to the owner's browser as a play request
  const sender = useMemo(
    (): ChangeSender | null =>
      stateKey && {
        seal: (body, id) => envelopeFor(stateKey.key, record.id, stateKey.keyVersion, body, id),
        post: (envelope) => postPlayRequest(record.id, 'change', envelope),
        outcomes: (ids) => fetchPlayOutcomes(record.id, ids),
      },
    [stateKey, record.id],
  );
  const { external, waiting, lost, forgetLost, open, store: dmStore } = useDmChanges(stateOpened, sender, reload);
  openChanges.current = open;
  const askRoll = useCallback(
    (roll: RollAsk) => {
      if (!stateKey) return;
      sendPlayRequest(stateKey.key, record.id, stateKey.keyVersion, { kind: 'roll', roll, at: Date.now() })
        .then(() => showToast(formatMessage(dictionary.characters.play.requests.sent, { name: ownerName })))
        .catch((err) => {
          console.error('[characters] Sending a roll request failed:', err);
          showToast(dictionary.characters.play.requests.sendFailed, 'danger');
        });
    },
    [stateKey, record.id, ownerName, dictionary],
  );
  const advancementRules = useMemo(() => ({ advancement: rules.advancement, playerAdvancement: rules.playerAdvancement }), [rules.advancement, rules.playerAdvancement]);
  const advancement = useAdvancement({
    campaignId: playable ? record.campaignId : null,
    characterId: record.id,
    ownerId: record.owner.id,
    identity,
    rules: advancementRules,
    level: sheetValue?.build.level ?? null,
  });
  const resolved = useMemo(() => (sheetValue ? resolveBuild(sheetValue.build, content) : null), [sheetValue, content]);
  /** Rolls the dice stream doesn't show; looked up for DM roles only */
  const [unproven, setUnproven] = useState<Issue[]>([]);
  useEffect(() => {
    setUnproven([]);
    if (!isDm || ownerIsDm || !resolved || !hasRolls(resolved.build)) return;
    let active = true;
    ensureCampaignKeys(record.campaignId, identity)
      .then((keys) => loadRollProofs(record.campaignId, record.owner.id, keys, identity))
      .catch((err: unknown) => {
        console.error('[characters] Looking up the rolls failed:', err);
        return [];
      })
      .then((rolls) => active && setUnproven(rollIssues(resolved, rolls, rules)));
    return () => {
      active = false;
    };
  }, [isDm, ownerIsDm, resolved, record.campaignId, record.owner.id, identity, rules]);
  // Characters of DM roles need no approval, so no level holds them
  const maxLevel = ownerIsDm ? MAX_LEVEL : approval ? checkedLevel(approval) : undefined;
  const checked = useMemo(
    () => [...(resolved ? validateResolved(resolved, content, { ...toRulesOptions(rules), ...(maxLevel === undefined ? {} : { maxLevel }) }) : []), ...unproven],
    [resolved, content, rules, maxLevel, unproven],
  );
  const loadedAllowances = useAllowances();
  // Allowing a point shows at once; the page's own load follows
  const [allowances, setAllowances] = useState(loadedAllowances);
  useEffect(() => setAllowances(loadedAllowances), [loadedAllowances]);
  const { open: points, allowed } = useMemo(
    () => (resolved ? splitProblems(characterProblems(resolved, checked, content), checked, resolved, allowances.points) : { open: [], allowed: [] }),
    [resolved, checked, content, allowances],
  );
  const violations = points.filter(({ issue }) => issue.severity === 'error').length;
  // Choices nobody made: no violation, but approving them unseen would settle a half-finished character
  const missing = points.length - violations;
  // No violation, but the Dungeon Master should know that nobody bought these values or saw them rolled
  const hints = checked.filter((issue) => issue.severity === 'warning' && HINTS.has(issue.code)).map((issue) => labels.issue(issue));
  const needsApproval = useMemo(() => (sheetValue ? approvalRequiredPicks(sheetValue.build, content) : []), [sheetValue, content]);
  const companions = sheetValue?.companions ?? [];
  const creatureName = useCreatureNames(companions.length > 0 || (changes ?? []).some((change) => change.field === 'companion') || isDm, lang);
  const [assigning, setAssigning] = useState(false);
  const confirmation = useConfirmation(dictionary.ui.cancel);
  const closeAssign = useCallback(() => setAssigning(false), []);

  if (failed && !opened) return <SheetClosed state="failed" onRetry={retry} dictionary={dictionary} />;
  if (!opened) {
    return (
      <p className="flex items-center justify-center py-16 text-fg-muted">
        <Icon name="loader" className="animate-spin text-accent" />
      </p>
    );
  }

  const card = opened.card.ok ? opened.card.value : null;
  const name = card?.name ?? dictionary.characters.card.unnamed;
  const story = opened.story.ok ? opened.story.value : null;
  const approved = approval?.state.kind === 'approved';
  /** Characters of DM roles wait for nobody, whatever an earlier approval says */
  const waits = ownerIsDm ? null : approval;
  const canApprove = isDm && !ownerIsDm && record.status === 'complete' && opened.sheet.ok && approval !== null && !approved;

  /** Names the way out for a sheet the reader can't open */
  const deniedText = (reason: DeniedSheet) => ({
    title: formatMessage(t.closed[reason].title, { name: ownerName }),
    text: formatMessage(t.closed[reason].text, { name: ownerName, step: dictionary.characterWizard.steps.sharing, toggle: dictionary.characters.sharing.sheetForPlayers }),
  });

  /** Allows a point as it stands or takes that back */
  const changePoint = async (problem: Problem, on: boolean) => {
    if (!resolved) return;
    const keys = await ensureCampaignKeys(record.campaignId, identity);
    const point = allowanceOf(problem.issue, checked, resolved);
    setAllowances({ points: await changeAllowance(record.campaignId, { id: record.id, ownerId: record.owner.id, ownerIsDm }, [{ point, on }], keys, identity), unknown: false });
  };

  const approve = async () => {
    if (!opened.sheet.ok) return;
    setBusy(true);
    setMessage(null);
    try {
      const kept = await approveCharacter(target, { handle: opened.sheet.handle, plaintext: opened.sheet.plaintext }, identity);
      if (kept) queueToast(t.approvedNow);
      else queueToast(formatMessage(t.approvedNotKept, { name: ownerName }), 'warning', 15_000);
      window.location.reload();
    } catch (err) {
      setMessage({ tone: 'danger', text: err instanceof CharacterApiError && err.status !== 500 ? err.message : t.approveFailed });
      setBusy(false);
    }
  };

  const release = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await releaseCharacter(record.id);
      window.location.assign(campaignPath(campaignPublicId));
    } catch (err) {
      setMessage({ tone: 'danger', text: err instanceof CharacterApiError && err.status !== 500 ? err.message : t.releaseFailed });
      setBusy(false);
    }
  };

  // What the rules check of a DM role says: nothing of it stands there while there is nothing to do
  const checkedWell = isDm && sheetValue !== null && points.length === 0 && !waits?.companions.length && !waits?.renew;
  const settledApproval = ownerIsDm || (approval !== null && (approved || (approval.settled && !approval.renew)));
  const approvalToRead = approval !== null && !settledApproval && approval.state.kind !== 'unread';
  const rulesToRead = isDm && sheetValue !== null && !(checkedWell && allowed.length === 0 && (ownerIsDm || approved || hints.length + needsApproval.length === 0));

  // DM roles get their actions in place of the owner's; other members see the owner's greyed out
  const approveLabel = violations > 0 ? t.approveWithIssues : t.approve;
  const owned = record.owner.id === identity.userId;
  // It counts as it is; approving it all the same stays possible
  const approvable = canApprove && approval?.settled === true && missing === 0;
  const menu: ActionMenuItem[] = [
    ...(approvable ? [{ id: 'approve', label: approveLabel, icon: 'shield-check' as const, disabled: busy, onSelect: () => void approve() }] : []),
    // Handed over while this page stays open: the owner removes it on the dashboard
    ...(owned ? [] : [{ id: 'release', label: t.release, icon: 'log-out' as const, tone: 'danger' as const, separated: approvable, disabled: busy, onSelect: () => confirmation.ask({ key: 'release', text: t.releaseConfirm, label: t.release, run: release }) }]),
  ];
  const actions = isDm ? (
    <>
      {canApprove && missing > 0 && (
        <ConfirmButton variant="secondary" size="sm" icon="shield-check" className="realm-sheet-head__whole" busy={busy} confirmLabel={formatMessage(t.approveOpenConfirm, { count: missing })} onConfirm={approve}>
          {busy ? t.approving : t.approveOpen}
        </ConfirmButton>
      )}
      {canApprove && missing === 0 && !approval?.settled && (
        <Button variant={violations > 0 ? 'secondary' : 'primary'} size="sm" icon="shield-check" className="realm-sheet-head__whole" busy={busy} onClick={() => void approve()}>
          {busy ? t.approving : approveLabel}
        </Button>
      )}
      {/* The same button and wizard as the player's */}
      {record.status === 'complete' && !record.handoverPending && (
        <OwnerActions dictionary={dictionary} complete editHref={campaignCharacterEditPath(campaignPublicId, record.publicId)} />
      )}
      {menu.length > 0 && (
        <div className="realm-sheet-head__menu">
          <ActionMenu label={formatMessage(dictionary.characters.card.menu, { name })} items={menu} busy={busy} />
        </div>
      )}
      {confirmation.bar('release')}
    </>
  ) : (
    <OwnerActions dictionary={dictionary} complete={record.status === 'complete'} lockedReason={formatMessage(t.ownerOnly, { name: record.owner.name })} />
  );
  const showAssign = isDm && record.status === 'complete';
  const assign = showAssign && (
    <>
      <Button variant="secondary" size="sm" icon="paw-print" onClick={() => setAssigning(true)}>
        {dictionary.characters.companions.assign}
      </Button>
      <DetailDrawer open={assigning} title={formatMessage(dictionary.characters.companions.assignTitle, { name })} onClose={closeAssign} closeLabel={dictionary.ui.close}>
        {assigning && <AssignCompanion record={record} identity={identity} dictionary={dictionary} lang={lang} onDone={closeAssign} />}
      </DetailDrawer>
    </>
  );
  const standing = advancement.value?.standing;
  const level = sheetValue?.build.level ?? card?.level ?? 1;

  const head = (parts?: HeadParts) => (
      <CharacterHeader
        parts={parts}
        dictionary={dictionary}
        portrait={<PortraitImage portrait={card?.portrait ?? null} art={card?.art} alt={formatMessage(dictionary.characters.card.portraitAlt, { name })} className="realm-sheet-head__image" />}
        name={name}
        subtitle={card ? [card.speciesLabel, card.classLabel, formatMessage(dictionary.characters.card.level, { level: card.level })].filter(Boolean).join(', ') : null}
        actions={actions}
        experience={
          <>
        {playable && rules.advancement === 'milestone' && (
          <div>
            <LevelGrant state={advancement} level={level} own={false} labels={dictionary.advancement} />
          </div>
        )}
        {playable && rules.advancement === 'xp' && standing && (
          <div className="space-y-2">
            <XpBar
              xp={standing.xp}
              level={level}
              labels={dictionary.advancement.bar}
              lang={lang}
              onChange={(xp) =>
                advancement.setXp(xp, dictionary.advancement.bar.dmReason).then(
                  () => showToast(dictionary.advancement.bar.saved),
                  (err: unknown) => {
                    console.error('[advancement] Setting XP failed:', err);
                    showToast(dictionary.advancement.bar.failed, 'danger');
                  },
                )
              }
            />
            {(advancement.value?.entered.length ?? 0) > 0 && (
              <p className="text-2xs text-fg-muted">
                {formatMessage(dictionary.advancement.bar.entered, {
                  items: new Intl.ListFormat(lang, { type: 'conjunction' }).format(
                    (advancement.value?.entered ?? []).map((entry) =>
                      formatMessage(entry.reason ? dictionary.advancement.bar.enteredReason : dictionary.advancement.bar.enteredItem, {
                        xp: entry.amount.toLocaleString(lang),
                        date: new Date(entry.at).toLocaleDateString(lang),
                        reason: entry.reason,
                      }),
                    ),
                  ),
                })}
              </p>
            )}
          </div>
        )}
          </>
        }
      >
        {record.status !== 'complete' && <Tag variant="warning">{dictionary.characters.card.draft}</Tag>}
        {isDm && record.status !== 'complete' && <p className="text-2xs text-fg-muted">{t.notComplete}</p>}
        <p className="text-xs text-fg-muted">{formatMessage(t.playedBy, { name: ownerName })}</p>
        {/* Nothing to do: one line instead of the boxes above the sheet */}
        {ownerIsDm ? isDm && <NoApprovalNeeded dictionary={dictionary} /> : approval && settledApproval && <ApprovalLine need={approval} also={checkedWell && allowed.length === 0 ? t.rulesOkShort : undefined} dictionary={dictionary} lang={lang} />}
      </CharacterHeader>
  );
  const notices = (
    <>

      {message && <Alert tone={message.tone}>{message.text}</Alert>}
      {(opened.card.ok ? opened.card.rollback : false) || (opened.sheet.ok && opened.sheet.rollback) ? (
        <Alert tone="warning" title={dictionary.characters.card.rollbackTitle}>
          {dictionary.characters.card.rollbackReview}
        </Alert>
      ) : null}
      {/* A damaged sheet is named where it would stand */}
      {[opened.card, opened.story].some((section) => !section.ok && section.reason === 'damaged') && (
        <Alert tone="danger">{dictionary.characters.card.damaged}</Alert>
      )}

      {playable && <RestUntaken lang={lang} campaignId={record.campaignId} characterId={record.id} />}
      {isDm && <EditWaiting campaignId={record.campaignId} characterId={record.id} ownerName={ownerName} userId={identity.userId} dictionary={dictionary} />}
      {isDm && (
        <ProposalNotice campaignId={record.campaignId} characterId={record.id} identity={identity} build={sheetValue?.build ?? null} content={content} labels={labels} dictionary={dictionary} lang={lang} />
      )}

      {/* What DM roles check before approving: approval state with changes and the rules */}
      {(approvalToRead || rulesToRead) && (
        <div className={`grid items-start gap-4${approvalToRead && rulesToRead ? ' lg:grid-cols-2' : ''}`}>
          {approvalToRead && (
            <section className="realm-surface space-y-3 px-5 py-4">
              <h2 className="font-serif text-lg font-medium text-heading">{dictionary.characters.approval.heading}</h2>
              <ApprovalLine need={approval} dictionary={dictionary} lang={lang} />
              {approval.state.kind === 'changed' && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-fg-muted">{t.diffHeading}</h3>
                  {changes === null ? (
                    <p className="text-xs text-fg-muted">{t.diffUnavailable}</p>
                  ) : changes.length === 0 || resolved === null ? (
                    <p className="text-xs text-fg-muted">{t.noChanges}</p>
                  ) : (
                    <ChangeList changes={changes} resolved={resolved} labels={labels} dictionary={dictionary} content={content} creatureName={creatureName} />
                  )}
                </div>
              )}
            </section>
          )}

          {rulesToRead && (
            <section className="realm-surface space-y-3 px-5 py-4">
              <h2 className="font-serif text-lg font-medium text-heading">{t.rulesHeading}</h2>
              {needsApproval.length > 0 && (
                <Alert tone="info">{formatMessage(t.needsApproval, { names: needsApproval.map((entry) => labels.text(entry.name)).join(', ') })}</Alert>
              )}
              {waits && waits.companions.length > 0 && (
                <Alert tone="warning">
                  {formatMessage(t.newCompanions, { names: waits.companions.map((companion) => `${companion.name} (${creatureName(companion.creature)})`).join(', ') })}
                </Alert>
              )}
              {waits?.renew && <Alert tone="warning">{dictionary.characters.approval.renewHint}</Alert>}
              {hints.map((hint) => (
                <Alert key={hint} tone="info">
                  {hint}
                </Alert>
              ))}
              {checkedWell && <Alert tone="success">{t.rulesOk}</Alert>}
              {resolved && points.length + allowed.length > 0 && (
                <RulePoints
                  points={points}
                  allowed={allowed}
                  issues={checked}
                  resolved={resolved}
                  unknown={allowances.unknown ? (allowances.damaged ? 'damaged' : 'unread') : null}
                  characterName={name}
                  playerName={ownerName}
                  labels={labels}
                  dictionary={dictionary}
                  lang={lang}
                  onChange={changePoint}
                />
              )}
            </section>
          )}
        </div>
      )}

    </>
  );

  const body = (session: PlaySessionValue | null) => (
    <div className="space-y-6">
      <div className="realm-sheet-back">
        <BackLink labels={dictionary.ui} fallback={campaignPath(campaignPublicId)} />
      </div>

      {session && derived ? (
        // DM roles: the playable sheet, as the owner sees it
        <div className="space-y-6 min-w-0">
          <PlayableSheet
            session={session}
            opened={{ sheet: sheetValue, story, state: stateOpened ? { value: stateOpened.value, handle: stateOpened.handle } : null, stateDamaged: false }}
            content={content}
            labels={labels}
            dictionary={dictionary}
            lang={lang}
            userId={identity.userId}
            inventory={inventory}
            countsWear={false}
            restsForPlayer={spellsAfterRest}
            companionAction={assign || undefined}
            portrait={<PortraitImage portrait={card?.portrait ?? null} art={card?.art} alt={formatMessage(dictionary.characters.card.portraitAlt, { name })} tall />}
            name={name}
            head={head}
            afterHead={
              <>
                {notices}
          <p className="flex items-start gap-2 text-xs text-fg-muted">
            <Icon name="info" className="shrink-0 mt-0.5" />
            {formatMessage(dictionary.characters.play.requests.dmNote, { name: ownerName })}
          </p>
          {waiting && (
            <p className="flex items-start gap-2 text-xs text-warning" role="status">
              <Icon name="hourglass" className="shrink-0 mt-0.5" />
              {waiting === 'server' ? dictionary.characters.play.requests.notSentYet : formatMessage(dictionary.characters.play.requests.waitingDevice, { name: ownerName })}
            </p>
          )}
          {lost && (
            <Alert tone="warning">
              {formatMessage(dictionary.characters.play.requests.lost[lost], { name: ownerName })}{' '}
              <button type="button" className="realm-details-link" onClick={forgetLost}>
                {dictionary.characters.play.requests.lost.read}
              </button>
            </Alert>
          )}
              </>
            }
          />
        </div>
      ) : derived ? (
        // Other members (and DM roles before the owner shared the play state): the same sheet, read only
        <SheetLayout head={head(stillHead(derived, labels, dictionary))}>
          <CharacterSheetTabs
            brief={{ name }}
            notices={
              <>
                {playable && opened.state.ok === false && <Alert tone="info">{formatMessage(dictionary.characters.play.requests.waiting, { name: ownerName })}</Alert>}
                {notices}
              </>
            }
            sheet={derived}
            build={sheetValue?.build ?? null}
            story={story}
            notes={sheetValue?.notes ?? ''}
            references={sheetValue?.references}
            content={content}
            labels={labels}
            dictionary={dictionary}
            lang={lang}
            userId={identity.userId}
            companions={companions}
            inventory={playable ? inventory : null}
            hiddenParts={isDm ? undefined : OTHER_MEMBER_HIDDEN_PARTS}
            companionAction={assign || undefined}
          />
        </SheetLayout>
      ) : (
        <SheetLayout head={head()}>
        {notices}
        <SheetClosed state={closed === 'unsure' ? (reloadFailed ? 'failed' : 'loading') : (closed ?? 'loading')} denied={closed === 'denied' && !opened.sheet.ok ? deniedText(deniedSheet(opened.sheet.reason, record.sections.sheet?.grants, isDm)) : undefined} onRetry={retry} dictionary={dictionary} />
        </SheetLayout>
      )}
    </div>
  );

  return stateOpened && derived ? (
    <PlaySession
      lang={lang}
      keyVersion={stateOpened.handle.keyVersion}
      writable
      store={dmStore}
      userId={identity.userId}
      opened={{ sheet: sheetValue, story, state: { value: stateOpened.value, handle: stateOpened.handle }, stateDamaged: false }}
      sheet={derived}
      sheetRevision={opened.sheet.ok ? opened.sheet.handle.revision : null}
      content={content}
      dictionary={dictionary}
      name={name}
      dropOwnXp={false}
      askRoll={askRoll}
      external={external}
    >
      {body}
    </PlaySession>
  ) : (
    body(null)
  );
}

/** Other members see the character's rolls, actions, spells, features and companions */
const OTHER_MEMBER_HIDDEN_PARTS = ['persona', 'inventory'] as const;

/** The message about a character handed over to its reader */
const RECEIVED_TOPIC = 'character-received';

function CharacterReview({ lang, userId, sources, ...initialProps }: CharacterReviewProps) {
  const dictionary = getTranslations(lang);
  const { record, outcomes, confirmed, failed, open, reload } = useReviewRecord(initialProps.record, initialProps.isDm);
  const props = { ...initialProps, record };
  // Handed over to this member while they looked at it: their own page takes it over, at once unless they have typed something here
  const received = record.owner.id === userId;
  const [stays, setStays] = useState(false);
  useEffect(() => {
    if (!received) return;
    if (hasTypedText()) setStays(true);
    else window.location.replace(characterPath(record.publicId) + window.location.hash);
  }, [received, record.publicId]);
  // The open cockpit of a phone, where the text may stand, would cover the hint
  const { received: hint, openOwn } = dictionary.characters.review;
  useEffect(() => {
    if (!stays) return;
    const open = { label: openOwn, run: () => window.location.assign(characterPath(record.publicId)) };
    return watchCockpitCover((covers) => (covers ? showLastingToast(hint, open, 'info', RECEIVED_TOPIC) : dismissToast(RECEIVED_TOPIC)));
  }, [stays, hint, openOwn, record.publicId]);
  // Other members don't see what a character carries
  const { campaignPublicId, isDm, modules } = initialProps;
  const papers = useMemo(() => (isDm && record.campaignId ? { id: record.campaignId, publicId: campaignPublicId, modules } : null), [isDm, record.campaignId, campaignPublicId, modules]);

  return (
    <>
    {stays && (
      <Alert tone="info" className="mb-4">
        <span className="flex flex-wrap items-center justify-between gap-3">
          <span>{hint}</span>
          <a className="realm-btn realm-btn--primary realm-btn--sm" href={characterPath(record.publicId)}>
            {openOwn}
          </a>
        </span>
      </Alert>
    )}
    <IdentityGate userId={userId} labels={dictionary.identity}>
      {(identity) => (
        <CampaignRulesGate sources={sources} campaignId={props.record.campaignId} characterId={props.record.id} identity={identity} dictionary={dictionary}>
          {(content) => (
            <SheetPapersProvider campaign={papers} characterId={props.record.id} identity={identity} isDm={props.isDm}>
              <Review {...props} outcomes={outcomes} confirmed={confirmed} reloadFailed={failed} openChanges={open} reload={reload} lang={lang} identity={identity} content={content} dictionary={dictionary} />
            </SheetPapersProvider>
          )}
        </CampaignRulesGate>
      )}
    </IdentityGate>
    </>
  );
}

export default withRules(CharacterReview);
