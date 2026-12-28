/**
 * The open points of a character for a DM role (plan section 7.11, phase
 * 10c). A single one is a card (PointDecision.tsx); several are wizard steps
 * in dependency order, each with a suggestion (an alternative from the
 * campaign, the level the campaign allows), a link to create new content and
 * a comment. A point may also be allowed as it stands (allowances.ts).
 *
 * Progress is stored as an encrypted draft proposal right away, so leaving
 * the page to create content loses nothing. Sending shows the proposal to
 * the player, who confirms or declines every point. Campaign content not
 * yet unlocked for the character is unlocked for it when sending.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { withRules } from '../../base/withRules';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import ConfirmButton from '../../base/ConfirmButton';
import Icon from '../../base/Icon';
import BackLink from '../../base/BackLink';
import TextField from '../../base/TextField';
import Wizard, { type WizardNotice } from '../../base/wizard/Wizard';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import type { WizardStep } from '../../base/wizard/types';
import IdentityGate from '../../identity/IdentityGate';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/characterWizard';
import '../../../i18n/parts/identity';
import '../../../i18n/parts/players';
import type { TranslationDictionary } from '../../../i18n/en';
import type { Identity } from '../../../lib/crypto/identity';
import { ensureCampaignKeys, type CampaignKeys } from '../../../lib/campaign/keys';
import { campaignCharacterPath } from '../../../lib/characters/paths';
import { approvalState, approvalTarget, openGrantedSection } from '../../../lib/characters/sharing';
import PointCard from '../../character/PointCard';
import { allowanceOf, splitProblems } from '../../../lib/characters/allowances';
import { AllowanceError, changeAllowance, loadAllowances, type AllowancePoints } from '../../../lib/characters/allowanceStore';
import PointDecision, { type PointAction } from './PointDecision';
import ProblemStep from './ProblemStep';
import { describeProblem, type ProblemText } from './problemText';
import { checkCharacter, problemKey, problemTarget, replaceField, takeoverContent, unlockForCharacter, type ProblemTarget } from '../../../lib/characters/campaignCheck';
import { contentForCharacter, loadCampaignContext, type CampaignContext } from '../../../lib/characters/campaignContext';
import { fetchCampaignCharacter } from '../../../lib/characters/client';
import { closeProposal, fetchProposal, openProposalAsDm, saveProposal, type OpenProposal } from '../../../lib/characters/proposals';
import type { ProposalResponse } from '../../../lib/characters/proposalWire';
import { resolveBuild } from '../../../lib/rules/srd521/choices';
import { newItemId, PROPOSAL_LIMITS, PROPOSAL_VERSION, type BuildChange, type DmProposal, type ProposalItem } from '../../../lib/rules/srd521/proposals';
import { formerLineage } from '../../../lib/rules/srd521/references';
import { isCharacterOptionKind } from '../../../lib/campaignContent/characterContent';
import { createRulesLabels, type RulesLabels } from '../../character/labels';
import { changeTitle, describeChange, proposalSteps, stepBuilds, type ItemStep } from '../../character/proposalText';
import { useCreatureNames } from '../../character/sheet/useCreatureNames';
import { formatMessage } from '../../../lib/ui/format';
import { useDelayedFlag } from '../../../lib/ui/useDelayedFlag';
import { showToast } from '../../../lib/ui/toast';
import { hasJoined, type CampaignCharacterRules } from '../../../lib/campaign/rules';
import type { ContentSource, RulesContent } from '../../../lib/rules/srd521/content';
import type { CampaignCharacterRecord } from '../../../lib/characters/wire';
import type { CharacterSheetSection } from '../../../lib/rules/srd521/parse';
import type { Problem } from '../../../lib/rules/srd521/problems';
import type { Issue } from '../../../lib/rules/srd521/types';
import type { CatalogCampaign } from '../../../lib/catalog/sync';
import { loadStoredIndex } from '../../../lib/catalog/sync';
import type { CatalogEntry } from '../../../lib/catalog/model';
import { catalogSuggestions, copyIntoCampaign } from '../../../lib/catalog/copy';
import { isCampaignDm } from '../../../lib/rbac';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import { loadCampaignLibrary } from '../../../lib/campaignContent/library';
import { fetchCampaignContent } from '../../../lib/campaignContent/client';
import { LIBRARY_CONTENT } from '../../../lib/campaignContent/kinds';
import { kindsOf } from '../../../lib/campaignContent/registry';
import { CONTENT_NAME_MAX, contentNameTarget, storeHandoff } from '../../../lib/ui/handoff';

interface CharacterTakeoverProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  campaignPublicId: string;
  playersHref: string;
  sources: ContentSource[];
  rules: CampaignCharacterRules;
  record: CampaignCharacterRecord;
  /** Characters of DM roles need no approval, so the starting level doesn't hold them */
  ownerIsDm: boolean;
  /** The user's other campaigns, for catalog suggestions */
  catalogCampaigns: CatalogCampaign[];
}

interface Session {
  record: CampaignCharacterRecord;
  keys: CampaignKeys;
  context: CampaignContext;
  sheet: CharacterSheetSection;
  characterName: string;
  content: RulesContent;
  offer: { content: RulesContent; resolved: ReturnType<typeof resolveBuild>; pending: Set<string> };
  problems: Problem[];
  issues: Issue[];
  /** The sheet with the content the character has, as the player's page checks it */
  resolved: ReturnType<typeof resolveBuild>;
  /** What DM roles allow on this sheet; a word when it could not be read */
  allowances: AllowancePoints;
  response: ProposalResponse;
  opened: OpenProposal | null;
  /** The sheet as it stands still needs the approval of a DM role */
  unapproved: boolean;
}

type Load = { kind: 'loading' } | { kind: 'failed'; message: string } | { kind: 'ready'; session: Session };

interface Draft {
  /** Decisions per problem key */
  items: Record<string, ProposalItem>;
  message: string;
}

const SAVE_DELAY_MS = 1500;
/** The player answers a proposal, or the sheet changes or is approved */
const LIVE_TABLES = ['characters', 'character_approvals', 'character_proposals'] as const;

async function openSession(props: CharacterTakeoverProps, identity: Identity, { takeover: t, characters }: TranslationDictionary): Promise<Load> {
  const keys = await ensureCampaignKeys(props.campaignId, identity);
  const { record } = props;
  const [card, sheet] = await Promise.all([
    openGrantedSection(record.id, 'card', record.sections.card, record.owner.signingKeys, keys),
    openGrantedSection(record.id, 'sheet', record.sections.sheet, record.owner.signingKeys, keys),
  ]);
  if (!sheet.ok) {
    const { title, text } = characters.review.closed[sheet.reason === 'damaged' ? 'damaged' : 'key'];
    return { kind: 'failed', message: `${title} ${formatMessage(text, { name: record.owner.name })}` };
  }
  const [context, allowances] = await Promise.all([
    loadCampaignContext(props.campaignId, keys, identity),
    loadAllowances(props.campaignId, keys, identity)
      .then((of) => of(record.id))
      .catch((err: unknown): AllowancePoints => {
        console.error('[takeover] Loading what is allowed on the sheet failed:', err);
        return 'locked';
      }),
  ]);
  const content = contentForCharacter(props.sources, context, record.id);
  const approval = (await approvalState(approvalTarget(record), sheet.plaintext)).kind;
  const joined = hasJoined(props.ownerIsDm, approval);
  const { problems, issues, resolved } = checkCharacter(sheet.value.build, content, props.rules, joined);
  const offered = takeoverContent(props.sources, context, record.id);
  const ctx = { characterId: record.id, campaignId: props.campaignId };
  const response = await fetchProposal(props.campaignId, record.id);
  let opened: OpenProposal | null;
  try {
    opened = await openProposalAsDm(response, ctx, keys);
  } catch (err) {
    console.error('[takeover] Opening the proposal failed:', err);
    return { kind: 'failed', message: t.proposalLocked };
  }
  return {
    kind: 'ready',
    session: {
      record,
      keys,
      context,
      sheet: sheet.value,
      characterName: card.ok ? card.value.name : '',
      content,
      offer: { content: offered.content, resolved: resolveBuild(sheet.value.build, offered.content), pending: offered.pending },
      problems,
      issues,
      resolved,
      allowances,
      response,
      opened,
      unapproved: !props.ownerIsDm && approval !== 'approved' && approval !== 'unread',
    },
  };
}

function draftFrom(opened: OpenProposal | null): Draft {
  if (!opened) return { items: {}, message: '' };
  const items: Record<string, ProposalItem> = {};
  // Points the player accepted are applied already; declined ones stay to rework
  const accepted = new Set((opened.answers?.answers ?? []).flatMap((answer) => (answer.accepted ? [answer.id] : [])));
  for (const item of opened.proposal.items) if (!accepted.has(item.id)) items[item.key ?? item.id] = item;
  return { items, message: opened.proposal.message };
}

/** Name of the former choice a problem is about, for "create new" */
function formerName(problem: Problem, sheet: CharacterSheetSection, labels: RulesLabels): string {
  const ref = problem.issue.params?.ref;
  const lineage = formerLineage(ref);
  if (!lineage) return '';
  const reference = sheet.references?.[lineage];
  return reference ? labels.text(reference.name) : '';
}

function changeLabel(change: BuildChange, step: ItemStep | undefined, labels: RulesLabels, session: Session, dictionary: TranslationDictionary, creatureName: (creature: string) => string, player: string, lang: string): string {
  const t = dictionary.takeover;
  const offer = session.offer;
  switch (change.kind) {
    case 'field':
      return labels.entry(change.field, change.to);
    case 'pick': {
      const slot = offer.resolved.slots.find((candidate) => candidate.id === change.slotId);
      return slot ? labels.pick(slot, change.to, offer.resolved) : change.to;
    }
    case 'level':
      return formatMessage(t.levelTo, { level: change.to });
    case 'remove': {
      const slot = offer.resolved.slots.find((candidate) => candidate.id === change.slotId);
      return formatMessage(t.removeTo, { names: change.picks.map((pick) => (slot ? labels.pick(slot, pick, offer.resolved) : pick)).join(', ') });
    }
    case 'note':
      return formatMessage(t.leaveToPlayer, { player });
    case 'companion':
      return formatMessage(t.companion, { name: change.name, creature: creatureName(change.creature) });
    // Points of the assistant (`character_update`): the same words the player reads
    case 'choice':
    case 'abilities':
    case 'background-bonus':
    case 'story':
    case 'alignment':
    case 'profile':
    case 'training': {
      return describeChange(change, step ? stepBuilds(step, offer.content) : [offer.resolved], { dictionary, labels, creatureName, lang });
    }
  }
}

interface TakeoverProps {
  session: Session;
  identity: Identity;
  dictionary: TranslationDictionary;
  props: CharacterTakeoverProps;
  /** Something changed: `current` answers with the proposal shown now, or null while the DM is at work here */
  onChanged: (current: () => ProposalResponse | null) => void;
}

function Takeover({ session, identity, dictionary, props, onChanged }: TakeoverProps) {
  const t = dictionary.takeover;
  const labels = useMemo(() => createRulesLabels(dictionary, props.lang, session.offer.content, session.sheet.references), [dictionary, props.lang, session]);
  const [draft, setDraft] = useState<Draft>(() => draftFrom(session.opened));
  const [response, setResponse] = useState(session.response);
  const [opened, setOpened] = useState(session.opened);
  const [saving, setSaving] = useState(false);
  // The note says "Saving..." only when a save takes longer than a moment ([UI-6])
  const showSaving = useDelayedFlag(saving);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<WizardNotice | null>(null);
  const key = useRef<Uint8Array | null>(session.opened?.key ?? null);
  const savedJson = useRef(JSON.stringify(draftFrom(session.opened)));
  /** The last save of the progress, over or not */
  const writing = useRef<Promise<void>>(Promise.resolve());
  const ctx = useMemo(() => ({ characterId: props.record.id, campaignId: props.campaignId }), [props.record.id, props.campaignId]);
  const creatureName = useCreatureNames(Object.values(draft.items).some((item) => item.change.kind === 'companion'), props.lang);

  const player = props.record.owner.name || dictionary.players.unnamedMember;
  const characterName = session.characterName || dictionary.characters.card.unnamed;
  const [allowances, setAllowances] = useState(session.allowances);
  const { open: problems, allowed } = useMemo(() => splitProblems(session.problems, session.issues, session.resolved, Array.isArray(allowances) ? allowances : []), [session, allowances]);
  const about = (problem: Problem): ProblemText => describeProblem(problem.issue, session.issues, session.offer.resolved, labels, dictionary, props.lang, { kind: 'dm', name: characterName });
  /** Neutral words: the player reads them too */
  const itemLabel = (problem: Problem) => describeProblem(problem.issue, session.issues, session.offer.resolved, labels, dictionary, props.lang).text.slice(0, PROPOSAL_LIMITS.label);
  /** Points the DM leaves as they are, by problem key */
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
  const keep = (problem: Problem, on: boolean) => {
    if (on) setItem(problem, null, '');
    setKept((current) => new Set([...[...current].filter((itemKey) => itemKey !== problemKey(problem)), ...(on ? [problemKey(problem)] : [])]));
  };
  const targets = useMemo(
    () => new Map(problems.map((problem) => [problemKey(problem), problemTarget(problem, session.sheet.build, session.offer, props.rules)])),
    [problems, session, props.rules],
  );

  // Catalog suggestions for choices from a previous campaign (phase 10e)
  const [catalogEntries, setCatalogEntries] = useState<CatalogEntry[] | null>(null);
  const [copying, setCopying] = useState<string | null>(null);
  const hasFormer = problems.some((problem) => problem.issue.code === 'content.former');
  useEffect(() => {
    if (!hasFormer) return;
    let active = true;
    loadStoredIndex(identity)
      .then((stored) => active && setCatalogEntries(stored.index.entries))
      .catch((err) => {
        console.error('[takeover] Loading the catalog failed:', err);
        if (active) setCatalogEntries([]);
      });
    return () => {
      active = false;
    };
  }, [hasFormer, identity]);

  const catalogFor = (problem: Problem) => {
    const ref = problem.issue.params?.ref;
    if (problem.issue.code !== 'content.former' || !catalogEntries || typeof ref !== 'string') return [];
    const campaigns = new Map(props.catalogCampaigns.filter((campaign) => isCampaignDm(campaign.role)).map((campaign) => [campaign.id, campaign.title]));
    return catalogSuggestions(ref, session.sheet.references ?? {}, catalogEntries, campaigns, labels.text).map((found) => ({ ...found, campaign: campaigns.get(found.entry.campaignId) ?? '' }));
  };

  const copyFromCatalog = async (entry: CatalogEntry, problemIndex: number) => {
    setCopying(entry.contentId);
    setNotice(null);
    try {
      // Keep the decisions made so far; the page opens again with the copy chosen
      if (JSON.stringify(draft) !== savedJson.current) await write(draft, 'draft');
      const sourceKeys = await ensureCampaignKeys(entry.campaignId, identity);
      const [from, records, to] = await Promise.all([
        loadCampaignLibrary(entry.campaignId, sourceKeys, identity),
        fetchCampaignContent(entry.campaignId, kindsOf(LIBRARY_CONTENT)),
        loadCampaignLibrary(props.campaignId, session.keys, identity),
      ]);
      const result = await copyIntoCampaign({ contentId: entry.contentId, from: { library: from, records }, to: { campaignId: props.campaignId, library: to, keys: session.keys }, identity });
      if (!result.ok) {
        setNotice({
          tone: 'warning',
          message: result.reason === 'foreign-dependency' ? formatMessage(t.catalogForeign, { names: result.names.join(', ') }) : result.reason === 'already-there' ? t.catalogAlready : t.catalogFailed,
        });
        return;
      }
      window.location.assign(`${window.location.pathname}?step=p${problemIndex}&created=${result.newId}`);
    } catch (err) {
      console.error('[takeover] Copying from the catalog failed:', err);
      setNotice({ tone: 'danger', message: t.catalogFailed });
    } finally {
      setCopying(null);
    }
  };

  const toProposal = useCallback(
    (value: Draft): DmProposal => ({
      version: PROPOSAL_VERSION,
      message: value.message,
      // Items in the order of the problems; decisions on problems that are gone stay
      items: [
        ...problems.flatMap((problem) => (value.items[problemKey(problem)] ? [value.items[problemKey(problem)]] : [])),
        ...Object.entries(value.items).filter(([itemKey]) => !problems.some((problem) => problemKey(problem) === itemKey)).map(([, item]) => item),
      ],
    }),
    [problems],
  );

  const write = useCallback(
    async (value: Draft, status: 'draft' | 'sent') => {
      const result = await saveProposal(response, ctx, session.keys, identity, toProposal(value), status, key.current);
      key.current = result.key;
      savedJson.current = JSON.stringify(value);
      const fresh = await fetchProposal(props.campaignId, props.record.id);
      setResponse(fresh);
      setOpened(await openProposalAsDm(fresh, ctx, session.keys));
    },
    [response, ctx, session.keys, identity, toProposal, props.campaignId, props.record.id],
  );

  const [action, setAction] = useState<PointAction | 'disallow' | null>(null);
  const [single] = problems;
  /** The only point, with nothing else to send: a card instead of the wizard */
  const card = single && problems.length === 1 && Object.keys(draft.items).every((itemKey) => itemKey === problemKey(single)) ? single : null;
  // One question answered on the spot is no progress to keep; other choices may lead to the content wizard and back
  const keepsProgress = !card || targets.get(problemKey(card))?.kind !== 'increases';

  // Progress is stored shortly after every decision
  useEffect(() => {
    const json = JSON.stringify(draft);
    if (json === savedJson.current || sending || action !== null || !keepsProgress) return;
    const timer = window.setTimeout(() => {
      setSaving(true);
      writing.current = write(draft, 'draft')
        .catch((err) => {
          console.error('[takeover] Saving the progress failed:', err);
          setNotice({ tone: 'danger', message: t.saveFailed });
        })
        .finally(() => setSaving(false));
    }, SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [draft, write, sending, action, keepsProgress, t.saveFailed]);

  // Back from creating content: select it in the step it was created for
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const created = params.get('created');
    const step = params.get('step');
    if (!created || !step) return;
    const problem = problems[Number(step.replace('p', ''))];
    const target = problem ? targets.get(problemKey(problem)) : undefined;
    const value = target && (target.kind === 'field' || target.kind === 'pick') ? target.options.find((option) => option.startsWith(`campaign:${created}@`)) : undefined;
    if (problem && target && value) {
      const change: BuildChange = target.kind === 'field' ? replaceField(session.sheet.build, session.offer.content, target.field, value) : { kind: 'pick', slotId: (target as Extract<ProblemTarget, { kind: 'pick' }>).slot.id, from: (target as Extract<ProblemTarget, { kind: 'pick' }>).from, to: value };
      setItem(problem, change, draft.items[problemKey(problem)]?.comment ?? '');
      showToast(t.createdSelected);
    }
    params.delete('created');
    window.history.replaceState(window.history.state, '', `${window.location.pathname}?${params.toString()}`);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once after loading
  }, []);

  const setItem = (problem: Problem, change: BuildChange | null, comment: string) => {
    setNotice(null);
    if (change) setKept((current) => new Set([...current].filter((itemKey) => itemKey !== problemKey(problem))));
    setDraft((current) => {
      const itemKey = problemKey(problem);
      const items = { ...current.items };
      if (!change) delete items[itemKey];
      else items[itemKey] = { id: current.items[itemKey]?.id ?? newItemId(), key: itemKey, label: itemLabel(problem), change, comment };
      return { ...current, items };
    });
  };

  /** Allows points for good or takes that back; the view follows what is stored then */
  const allow = async (points: readonly Problem[], on: boolean) => {
    if (points.length === 0) return;
    const character = { id: props.record.id, ownerId: props.record.owner.id, ownerIsDm: props.ownerIsDm };
    const changes = points.map((problem) => ({ point: allowanceOf(problem.issue, session.issues, session.resolved), on }));
    setAllowances(await changeAllowance(props.campaignId, character, changes, session.keys, identity));
  };
  const allowError = (err: unknown): string => {
    console.error('[takeover] Changing what is allowed on the sheet failed:', err);
    const code = err instanceof AllowanceError ? err.code : null;
    return code === 'no-keys' ? formatMessage(t.card.allowNoKeys, { player }) : code === 'locked' ? t.card.allowedUnknown : t.card.allowFailed;
  };

  const send = async (value: Draft = draft): Promise<void> => {
    setSending(true);
    setNotice(null);
    try {
      await allow(keptPoints, true);
    } catch (err) {
      setNotice({ tone: 'danger', message: allowError(err) });
      setSending(false);
      return;
    }
    try {
      const proposal = toProposal(value);
      const pendingRefs = proposal.items.flatMap((item) =>
        (item.change.kind === 'field' || item.change.kind === 'pick') && session.offer.pending.has(item.change.to) ? [item.change.to] : [],
      );
      await unlockForCharacter(props.campaignId, session.keys, identity, session.context, props.record.id, pendingRefs);
      await write(value, 'sent');
      setDraft(value);
      showToast(t.sent);
    } catch (err) {
      console.error('[takeover] Sending failed:', err);
      setNotice({ tone: 'danger', message: t.sendFailed });
    } finally {
      setSending(false);
    }
  };

  /** Nothing left to send: what was kept is allowed, then back to the list */
  const finish = async () => {
    setSending(true);
    try {
      await allow(keptPoints, true);
      await writing.current;
      if (key.current) await closeProposal(ctx);
      window.location.assign(props.playersHref);
    } catch (err) {
      setNotice({ tone: 'danger', message: allowError(err) });
      setSending(false);
    }
  };

  /** One step of a card; the draft stays as it is stored */
  const act = async (name: PointAction | 'disallow', step: () => Promise<void>) => {
    setAction(name);
    setNotice(null);
    try {
      await step();
    } catch (err) {
      setNotice({ tone: 'danger', message: name === 'withdraw' ? t.closeFailed : allowError(err) });
    } finally {
      setAction(null);
    }
  };
  /** Takes the stored proposal back; `value` is what stays chosen here */
  const forgetProposal = async (value: Draft) => {
    savedJson.current = JSON.stringify(value);
    setDraft(value);
    // A save on its way would bring the proposal back
    await writing.current;
    if (!key.current) return;
    await closeProposal(ctx);
    key.current = null;
    savedJson.current = JSON.stringify(value);
    setOpened(null);
    setResponse(await fetchProposal(props.campaignId, props.record.id));
  };

  const close = async () => {
    try {
      await closeProposal(ctx);
      window.location.assign(props.playersHref);
    } catch (err) {
      console.error('[takeover] Closing failed:', err);
      setNotice({ tone: 'danger', message: t.closeFailed });
    }
  };

  const createLink = (problem: Problem, target: ProblemTarget, index: number): { href: string; remember: () => void } | null => {
    const kind = target.kind === 'field' ? target.field : target.kind === 'pick' ? target.slot.kind : null;
    if (!kind || !isCharacterOptionKind(kind)) return null;
    const back = `${window.location.pathname}?step=p${index}`;
    const name = formerName(problem, session.sheet, labels);
    return {
      href: `/campaigns/${props.campaignPublicId}/content/new?kind=${kind}&return=${encodeURIComponent(back)}`,
      remember: () => {
        if (name) storeHandoff(contentNameTarget(props.campaignId, kind), name, CONTENT_NAME_MAX);
      },
    };
  };

  const answers = new Map((opened?.answers?.answers ?? []).map((answer) => [answer.id, answer]));
  const proposalItems = toProposal(draft).items;
  // Points build on each other: a new background first, then its equipment
  const itemSteps = new Map(proposalSteps(session.sheet.build, proposalItems).map((step) => [step.item.id, step]));

  // Accepted points are on the sheet already and leave the draft; their answers stay readable here
  const acceptedItems = (opened?.proposal.items ?? []).filter((item) => answers.get(item.id)?.accepted);
  const acceptedSteps = new Map(proposalSteps(session.sheet.build, acceptedItems).map((step) => [step.item.id, step]));

  const point = (item: ProposalItem, step: ItemStep | undefined) => {
    const answer = answers.get(item.id);
    // An accepted point is solved: the sentence about it no longer holds
    const title = answer?.accepted && step ? changeTitle(step, session.offer.content, labels, dictionary) : '';
    return (
      <li key={item.id} className="rounded-lg border border-line-subtle bg-surface px-3 py-2 space-y-1">
        <p className="text-xs text-fg-muted">{title || item.label || (step && changeTitle(step, session.offer.content, labels, dictionary))}</p>
        <p className="text-sm text-fg">{changeLabel(item.change, step, labels, session, dictionary, creatureName, player, props.lang)}</p>
        {item.change.kind === 'story' && <p className="text-xs text-fg-secondary whitespace-pre-line">{item.change.text}</p>}
        {item.comment && <p className="text-xs text-fg-secondary whitespace-pre-line">{item.comment}</p>}
        {answer && (
          <p className={`flex items-center gap-1.5 text-xs ${answer.accepted ? 'text-success' : 'text-warning'}`}>
            <Icon name={answer.accepted ? 'check' : 'close'} />
            {answer.accepted ? t.accepted : t.declined}
            {answer.comment && <span className="text-fg-secondary">: {answer.comment}</span>}
          </p>
        )}
      </li>
    );
  };

  const keptPoints = problems.filter((problem) => kept.has(problemKey(problem)));
  const onlyKept = proposalItems.length === 0 && keptPoints.length > 0;
  /** Points without any decision so far */
  const undecided = problems.filter((problem) => !kept.has(problemKey(problem)) && !draft.items[problemKey(problem)]);

  const allowedCards = allowed.map((problem) => (
    <PointCard key={problemKey(problem)} settled title={t.card.allowed} text={`${about(problem).text} ${t.card.allowedText}`}>
      <Button variant="secondary" size="sm" icon="close" busy={action === 'disallow'} disabled={action !== null} onClick={() => void act('disallow', () => allow([problem], false))}>
        {t.card.disallow}
      </Button>
    </PointCard>
  ));

  const unread = !Array.isArray(allowances) && <Alert tone="warning">{allowances === 'damaged' ? t.card.allowedDamaged : t.card.allowedUnknown}</Alert>;

  const settled = problems.length === 0 && proposalItems.length === 0;
  // Waiting for the player, or done: what changes elsewhere shows at once. Nothing typed or chosen here is lost
  const atWork = sending || saving || action !== null || kept.size > 0 || JSON.stringify(draft) !== savedJson.current || !(settled || opened?.status === 'sent');
  const shown = useRef<ProposalResponse | null>(null);
  useEffect(() => {
    shown.current = atWork ? null : response;
  });
  useRealtime(props.campaignId, LIVE_TABLES, () => onChanged(() => shown.current), { throttleMs: 1000 });

  const reviewLink = (
    <a className="realm-btn realm-btn--primary realm-btn--md" href={campaignCharacterPath(props.campaignPublicId, props.record.publicId)}>
      <Icon name="arrow-right" />
      {t.card.reviewSheet}
    </a>
  );
  if (settled || card) {
    const item = card ? draft.items[problemKey(card)] : undefined;
    const answer = item && answers.get(item.id);
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <BackLink labels={dictionary.ui} fallback={props.playersHref} />
        <div>
          <h1 className="font-serif text-2xl font-bold text-heading">{formatMessage(t.title, { name: characterName })}</h1>
          <p className="text-sm text-fg-muted">{formatMessage(t.subtitle, { player })}</p>
        </div>
        {card && unread}
        {card && (
          <PointDecision
            about={about(card)}
            player={player}
            target={targets.get(problemKey(card)) ?? { kind: 'note' }}
            item={item}
            session={session}
            labels={labels}
            dictionary={dictionary}
            lang={props.lang}
            catalog={card.issue.code === 'content.former' ? { entries: catalogFor(card), copying, onCopy: (entry) => void copyFromCatalog(entry, 0) } : null}
            create={createLink(card, targets.get(problemKey(card)) ?? { kind: 'note' }, 0)}
            sent={opened?.status === 'sent' && item ? (item.change.kind === 'note' ? about(card).text : changeLabel(item.change, itemSteps.get(item.id), labels, session, dictionary, creatureName, player, props.lang)) : null}
            declined={answer && !answer.accepted ? { comment: answer.comment } : null}
            busy={sending ? 'send' : action === 'disallow' ? null : action}
            error={notice?.tone === 'info' ? null : (notice?.message ?? null)}
            onChange={(change, comment) => setItem(card, change, comment)}
            onSend={(change, comment) => {
              const itemKey = problemKey(card);
              void send({ message: draft.message, items: { [itemKey]: { id: item?.id ?? newItemId(), key: itemKey, label: itemLabel(card), change, comment } } });
            }}
            onAllow={() =>
              void act('allow', async () => {
                await allow([card], true);
                await forgetProposal({ items: {}, message: '' });
              })
            }
            onWithdraw={() => void act('withdraw', () => forgetProposal(draft))}
          />
        )}
        {settled && acceptedItems.length > 0 && (
          <PointCard settled title={formatMessage(t.card.accepted, { player })} text={session.unapproved ? t.card.needsReview : undefined}>
            <ol className="space-y-2">{acceptedItems.map((item) => point(item, acceptedSteps.get(item.id)))}</ol>
            {session.unapproved && reviewLink}
          </PointCard>
        )}
        {settled && acceptedItems.length === 0 && session.unapproved && (
          <PointCard title={t.card.toApprove} text={t.card.toApproveText}>
            {reviewLink}
          </PointCard>
        )}
        {allowedCards}
        {!card && notice && <Alert tone="danger">{notice.message}</Alert>}
        {!card && allowed.length === 0 && acceptedItems.length === 0 && !session.unapproved && <Alert tone="success">{t.noProblems}</Alert>}
      </div>
    );
  }

  const steps: WizardStep<Draft>[] = [
    ...problems.map((problem, index): WizardStep<Draft> => {
      const target = targets.get(problemKey(problem)) ?? { kind: 'note' };
      return {
        key: `p${index}`,
        label: about(problem).title.slice(0, 80),
        open: undecided.includes(problem),
        render: () => (
          <ProblemStep
            target={target}
            item={draft.items[problemKey(problem)]}
            about={about(problem)}
            kept={kept.has(problemKey(problem))}
            onKeep={(on) => keep(problem, on)}
            session={session}
            labels={labels}
            create={createLink(problem, target, index)}
            player={player}
            dictionary={dictionary}
            lang={props.lang}
            onChange={(change, comment) => setItem(problem, change, comment)}
            catalog={problem.issue.code === 'content.former' ? { entries: catalogFor(problem), copying, onCopy: (entry) => void copyFromCatalog(entry, index) } : null}
          />
        ),
      };
    }),
    {
      key: 'send',
      label: t.sendStep,
      hideAside: true,
      validate: () => (proposalItems.length === 0 && keptPoints.length === 0 ? t.nothingToSend : null),
      render: () => (
        <div className="space-y-5">
          <WizardStepHeader title={!onlyKept ? formatMessage(t.sendTitle, { player }) : undecided.length > 0 ? t.partKept : t.done} description={!onlyKept ? formatMessage(t.sendText, { player }) : undecided.length > 0 ? undefined : t.allKept} />
          {undecided.length > 0 && undecided.length < problems.length && <Alert tone="info">{formatMessage(t.stillOpen, { points: undecided.map((problem) => about(problem).title).join(', ') })}</Alert>}
          {opened?.status === 'sent' && <Alert tone="info">{formatMessage(t.waitingForPlayer, { player })}</Alert>}
          {opened?.staleAnswers && <Alert tone="info">{formatMessage(t.staleAnswers, { player })}</Alert>}
          {acceptedItems.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-sm font-semibold text-fg">{formatMessage(t.acceptedPoints, { player })}</h3>
              <ol className="space-y-2">{acceptedItems.map((item) => point(item, acceptedSteps.get(item.id)))}</ol>
            </section>
          )}
          {keptPoints.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-sm font-semibold text-fg">{t.keptPoints}</h3>
              <ul className="space-y-2">
                {keptPoints.map((problem) => (
                  <li key={problemKey(problem)} className="rounded-lg border border-line-subtle bg-surface px-3 py-2 space-y-1">
                    <p className="text-xs text-fg-muted">{about(problem).title}</p>
                    <p className="text-sm text-fg">{about(problem).text}</p>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {onlyKept ? null : proposalItems.length === 0 ? (
            <p className="text-sm text-fg-muted">{acceptedItems.length > 0 ? t.allAccepted : t.nothingToSend}</p>
          ) : (
            <ol className="space-y-2">
              {proposalItems.map((item) => point(item, itemSteps.get(item.id)))}
            </ol>
          )}
          {!onlyKept && <TextField label={formatMessage(t.message, { player })} value={draft.message} rows={3} maxLength={PROPOSAL_LIMITS.message} onChange={(message) => setDraft((current) => ({ ...current, message }))} />}
          {opened && (
            <div className="flex justify-end">
              <ConfirmButton variant="ghost" size="sm" icon="close" confirmLabel={t.closeConfirm} onConfirm={() => void close()}>
                {t.close}
              </ConfirmButton>
            </div>
          )}
        </div>
      ),
    },
  ];

  const statusText = showSaving ? t.saving : opened ? formatMessage(t.status[opened.status], { player }) : t.notSaved;

  return (
    <div className="space-y-6">
    {unread}
    <Wizard
      title={formatMessage(t.title, { name: characterName })}
      subtitle={formatMessage(t.subtitle, { player })}
      icon="users"
      steps={steps}
      data={draft}
      onUpdate={(patch) => setDraft((current) => ({ ...current, ...patch }))}
      labels={dictionary.wizard}
      submitLabel={onlyKept ? t.done : opened?.status === 'draft' || !opened ? formatMessage(t.send, { player }) : t.sendAgain}
      submittingLabel={t.sending}
      isSubmitting={sending}
      onSubmit={() => void (onlyKept ? finish() : send())}
      cancelHref={props.playersHref}
      isDirty={false}
      notice={notice}
      navFooterNote={
        <p className="flex items-center gap-1.5 text-2xs text-fg-muted" aria-live="polite">
          <Icon name={showSaving ? 'loader' : 'save'} className={showSaving ? 'animate-spin' : undefined} />
          {statusText}
        </p>
      }
    />
    {allowedCards}
    </div>
  );
}

function Loader({ identity, dictionary, props }: { identity: Identity; dictionary: TranslationDictionary; props: CharacterTakeoverProps }) {
  const t = dictionary.takeover;
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [run, setRun] = useState(0);
  useEffect(() => {
    let active = true;
    openSession(props, identity, dictionary)
      .then((next) => active && setLoad(next))
      .catch((err) => {
        console.error('[takeover] Loading failed:', err);
        if (active) setLoad({ kind: 'failed', message: t.loadFailed });
      });
    return () => {
      active = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the page decides the character; `refresh` loads what changes
  }, [identity]);

  /** What became of the character and its proposal meanwhile */
  const refresh = async (session: Session, current: () => ProposalResponse | null) => {
    if (!current()) return;
    try {
      const [record, response] = await Promise.all([fetchCampaignCharacter(props.campaignId, props.record.publicId), fetchProposal(props.campaignId, props.record.id)]);
      const now = current();
      // Signals name no character: mostly it is another one
      if (!now || JSON.stringify([record, response]) === JSON.stringify([session.record, now])) return;
      const next = await openSession({ ...props, record }, identity, dictionary);
      if (next.kind !== 'ready' || !current()) return;
      setLoad(next);
      setRun((count) => count + 1);
    } catch (err) {
      console.error('[takeover] Loading what changed failed:', err);
    }
  };

  if (load.kind === 'loading') {
    return (
      <p className="flex items-center justify-center gap-2 py-16 text-sm text-fg-muted">
        <Icon name="loader" className="animate-spin text-accent" />
        {t.loading}
      </p>
    );
  }
  if (load.kind === 'failed') {
    return (
      <div className="max-w-xl mx-auto my-10">
        <Alert tone="danger">{load.message}</Alert>
      </div>
    );
  }
  return <Takeover key={run} session={load.session} identity={identity} dictionary={dictionary} props={{ ...props, record: load.session.record }} onChanged={(current) => void refresh(load.session, current)} />;
}

function CharacterTakeover(props: CharacterTakeoverProps) {
  const dictionary = getTranslations(props.lang);
  return (
    <IdentityGate userId={props.userId} labels={dictionary.identity}>
      {(identity) => <Loader identity={identity} dictionary={dictionary} props={props} />}
    </IdentityGate>
  );
}

export default withRules(CharacterTakeover);
