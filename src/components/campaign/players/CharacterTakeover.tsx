/**
 * Character takeover (plan section 7.11, phase 10c): a DM role works
 * through the problems of a character in dependency order. Every problem is
 * a wizard step with a suggestion (an alternative from the campaign, the
 * level the campaign allows), a link to create new content and a comment.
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
import OptionCard from '../../base/OptionCard';
import SearchField from '../../base/SearchField';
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
import { approvalState, approvalTarget, openGrantedSection } from '../../../lib/characters/sharing';
import DifferenceTable from '../../character/DifferenceTable';
import IncreasePicker from '../../character/IncreasePicker';
import { deriveCharacterSheet } from '../../../lib/rules/srd521/derive';
import { fittingIncreases, isIncreaseChoice } from '../../../lib/rules/srd521/increases';
import { describeProblem, type ProblemText } from './problemText';
import { checkCharacter, problemKey, problemTarget, replaceField, takeoverContent, unlockForCharacter, type ProblemTarget } from '../../../lib/characters/campaignCheck';
import { contentForCharacter, loadCampaignContext, type CampaignContext } from '../../../lib/characters/campaignContext';
import { closeProposal, fetchProposal, openProposalAsDm, saveProposal, type OpenProposal } from '../../../lib/characters/proposals';
import type { ProposalResponse } from '../../../lib/characters/proposalWire';
import { resolveBuild } from '../../../lib/rules/srd521/choices';
import { applyChange, newItemId, PROPOSAL_LIMITS, PROPOSAL_VERSION, type BuildChange, type DmProposal, type ProposalItem } from '../../../lib/rules/srd521/proposals';
import { formerLineage } from '../../../lib/rules/srd521/references';
import { isCharacterOptionKind } from '../../../lib/campaignContent/characterContent';
import { createRulesLabels, type RulesLabels } from '../../character/labels';
import { changeTitle, describeChange, proposalSteps, sheetDifferences, stepBuilds, type ItemStep } from '../../character/proposalText';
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
  keys: CampaignKeys;
  context: CampaignContext;
  sheet: CharacterSheetSection;
  characterName: string;
  content: RulesContent;
  offer: { content: RulesContent; resolved: ReturnType<typeof resolveBuild>; pending: Set<string> };
  problems: Problem[];
  issues: Issue[];
  response: ProposalResponse;
  opened: OpenProposal | null;
}

type Load = { kind: 'loading' } | { kind: 'failed'; message: string } | { kind: 'ready'; session: Session };

interface Draft {
  /** Decisions per problem key */
  items: Record<string, ProposalItem>;
  message: string;
}

const MAX_OPTIONS_SHOWN = 60;
const SAVE_DELAY_MS = 1500;

async function openSession(props: CharacterTakeoverProps, identity: Identity, t: TranslationDictionary['takeover']): Promise<Load> {
  const keys = await ensureCampaignKeys(props.campaignId, identity);
  const { record } = props;
  const [card, sheet] = await Promise.all([
    openGrantedSection(record.id, 'card', record.sections.card, record.owner.signingKeys, keys),
    openGrantedSection(record.id, 'sheet', record.sections.sheet, record.owner.signingKeys, keys),
  ]);
  if (!sheet.ok) return { kind: 'failed', message: t.sheetLocked };
  const context = await loadCampaignContext(props.campaignId, keys, identity);
  const content = contentForCharacter(props.sources, context, record.id);
  const joined = hasJoined(props.ownerIsDm, (await approvalState(approvalTarget(record), sheet.plaintext)).kind);
  const { problems, issues } = checkCharacter(sheet.value.build, content, props.rules, joined);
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
      keys,
      context,
      sheet: sheet.value,
      characterName: card.ok ? card.value.name : '',
      content,
      offer: { content: offered.content, resolved: resolveBuild(sheet.value.build, offered.content), pending: offered.pending },
      problems,
      issues,
      response,
      opened,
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

function changeLabel(change: BuildChange, step: ItemStep | undefined, labels: RulesLabels, session: Session, dictionary: TranslationDictionary, creatureName: (creature: string) => string): string {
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
      return t.leaveToPlayer;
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
      return describeChange(change, step ? stepBuilds(step, offer.content) : [offer.resolved], { dictionary, labels, creatureName });
    }
  }
}

function ProblemStep({
  target,
  item,
  about,
  kept,
  onKeep,
  session,
  labels,
  create,
  t,
  dictionary,
  clearSearch,
  onChange,
  catalog,
}: {
  /** Catalog suggestions for a choice from a previous campaign */
  catalog: { entries: { entry: CatalogEntry; same: boolean; campaign: string }[]; copying: string | null; onCopy: (entry: CatalogEntry) => void } | null;
  clearSearch: string;
  target: ProblemTarget;
  item: ProposalItem | undefined;
  about: ProblemText;
  /** The DM decided to leave the point as it is */
  kept: boolean;
  onKeep: (kept: boolean) => void;
  session: Session;
  labels: RulesLabels;
  /** Link to the content wizard; `remember` hands the former name over on click (never in the URL) */
  create: { href: string; remember: () => void } | null;
  t: TranslationDictionary['takeover'];
  dictionary: TranslationDictionary;
  onChange: (change: BuildChange | null, comment: string) => void;
}) {
  const [query, setQuery] = useState('');
  const comment = item?.comment ?? '';
  const stored = session.sheet.build;
  const fitting = () => (target.kind === 'increases' ? fittingIncreases(stored.backgroundBonus, target.allowed, stored.abilities?.base ?? null) : {});
  const [increases, setIncreases] = useState(() => (item?.change.kind === 'background-bonus' ? item.change.bonus : fitting()));
  const differences =
    item?.change.kind === 'background-bonus'
      ? sheetDifferences(deriveCharacterSheet(stored, session.offer.content), deriveCharacterSheet(applyChange(stored, item.change), session.offer.content), labels, dictionary)
      : [];
  const selected = item?.change;
  const offer = session.offer;

  const optionName = (value: string) =>
    target.kind === 'field' ? labels.entry(target.field, value) : target.kind === 'pick' ? labels.pick(target.slot, value, offer.resolved) : value;
  const options = target.kind === 'field' || target.kind === 'pick' ? target.options : [];
  const filtered = options.filter((value) => optionName(value).toLowerCase().includes(query.trim().toLowerCase())).slice(0, MAX_OPTIONS_SHOWN);
  const current =
    target.kind === 'field' ? (target.current ? labels.entry(target.field, target.current) : t.nothingChosen) : target.kind === 'pick' ? (target.from ? labels.pick(target.slot, target.from, offer.resolved) : t.nothingChosen) : null;
  const isSelected = (value: string) =>
    selected !== undefined && ((selected.kind === 'field' && selected.to === value) || (selected.kind === 'pick' && selected.to === value));
  const choose = (value: string) => {
    if (target.kind === 'field') onChange(replaceField(session.sheet.build, offer.content, target.field, value), comment);
    if (target.kind === 'pick') onChange({ kind: 'pick', slotId: target.slot.id, from: target.from, to: value }, comment);
  };

  return (
    <div className="space-y-5">
      <WizardStepHeader title={about.title} description={[about.text, about.meaning].filter(Boolean).join(' ')} />
      {current !== null && (
        <p className="text-sm text-fg-secondary">
          <span className="text-fg-muted">{t.current}: </span>
          {current}
        </p>
      )}
      {target.kind === 'increases' && (
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fg">{t.solve}</h3>
          <IncreasePicker
            allowed={target.allowed}
            value={increases}
            base={session.sheet.build.abilities?.base ?? null}
            labels={labels}
            t={dictionary.characterWizard.abilitiesStep}
            onChange={(bonus) => {
              setIncreases(bonus);
              if (isIncreaseChoice(bonus, target.allowed, session.sheet.build.abilities?.base ?? null)) onChange({ kind: 'background-bonus', bonus }, selected?.kind === 'background-bonus' ? comment : '');
              // A half changed choice is none: the former one must not be sent instead
              else if (selected?.kind === 'background-bonus') onChange(null, '');
            }}
          />
          <DifferenceTable differences={differences} t={dictionary.proposals} />
        </section>
      )}
      {target.kind === 'level' && (
        <OptionCard
          title={formatMessage(t.levelTo, { level: target.to })}
          description={t.levelHint}
          checked={selected?.kind === 'level'}
          onSelect={() => onChange({ kind: 'level', to: target.to }, comment)}
        />
      )}
      {target.kind === 'remove' && (
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fg">{t.removeTitle}</h3>
          <p className="text-xs text-fg-muted">{formatMessage(t.removeHint, { count: target.count })}</p>
          <div role="group" aria-label={t.removeTitle} className="grid gap-2 sm:grid-cols-2">
            {target.picks.map((value) => {
              const removed = selected?.kind === 'remove' ? selected.picks : [];
              const checked = removed.includes(value);
              return (
                <OptionCard
                  key={value}
                  role="checkbox"
                  title={labels.pick(target.slot, value, offer.resolved)}
                  checked={checked}
                  disabled={!checked && removed.length >= target.count}
                  onSelect={() => {
                    const next = checked ? removed.filter((pick) => pick !== value) : [...removed, value];
                    onChange(next.length > 0 ? { kind: 'remove', slotId: target.slot.id, picks: next } : null, comment);
                  }}
                />
              );
            })}
          </div>
        </section>
      )}
      {(target.kind === 'field' || target.kind === 'pick') && (
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fg">{t.alternative}</h3>
          {options.length > 8 && <SearchField value={query} onChange={setQuery} placeholder={t.search} label={t.search} hideLabel clearLabel={clearSearch} />}
          {options.length === 0 ? (
            <p className="text-xs text-fg-muted">{t.noOptions}</p>
          ) : (
            <div role="radiogroup" aria-label={t.alternative} className="grid gap-2 sm:grid-cols-2">
              {filtered.map((value) => (
                <OptionCard
                  key={value}
                  title={optionName(value)}
                  checked={isSelected(value)}
                  onSelect={() => choose(value)}
                  hint={offer.pending.has(value) ? t.unlocksForCharacter : undefined}
                />
              ))}
            </div>
          )}
        </section>
      )}
      {catalog && catalog.entries.length > 0 && (
        <section className="space-y-2 rounded-lg border border-line-subtle bg-surface-sunken p-3">
          <h3 className="text-sm font-semibold text-fg">{t.catalogTitle}</h3>
          <p className="text-xs text-fg-muted">{t.catalogHint}</p>
          <ul className="space-y-2">
            {catalog.entries.map(({ entry, same, campaign }) => (
              <li key={entry.contentId} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line-subtle bg-surface px-3 py-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-fg">{labels.text(entry.name)}</p>
                  <p className="text-2xs text-fg-muted">{[formatMessage(t.catalogFrom, { campaign }), same ? t.catalogSame : null].filter(Boolean).join(' · ')}</p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  icon="copy"
                  busy={catalog.copying === entry.contentId}
                  disabled={catalog.copying !== null}
                  onClick={() => catalog.onCopy(entry)}
                >
                  {t.catalogCopy}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-fg">{target.kind === 'note' ? t.decide : t.orElse}</h3>
        <div role="radiogroup" aria-label={t.decide} className="grid gap-2 sm:grid-cols-2">
          {about.keepable && <OptionCard title={t.keep} description={t.keepHint} icon="check" checked={kept} onSelect={() => {
                setIncreases(fitting());
                onKeep(true);
              }} />}
          <OptionCard
            title={t.leaveToPlayer}
            description={t.leaveHint}
            icon="user"
            checked={selected?.kind === 'note'}
            onSelect={() => {
              setIncreases(fitting());
              onChange({ kind: 'note' }, comment || about.ask);
            }}
          />
        </div>
      </section>
      <div className="flex flex-wrap items-center gap-3 empty:hidden">
        {create && (
          <a className="realm-btn realm-btn--ghost realm-btn--sm" href={create.href} onClick={create.remember}>
            <Icon name="plus" />
            {t.createNew}
          </a>
        )}
        {(selected || kept) && (
          <Button variant="ghost" size="sm" icon="close" onClick={() => {
              setIncreases(fitting());
              if (kept) onKeep(false);
              else onChange(null, '');
            }}>
            {t.clear}
          </Button>
        )}
      </div>
      {selected && <TextField label={t.comment} value={comment} rows={2} maxLength={PROPOSAL_LIMITS.comment} onChange={(value) => onChange(selected, value)} />}
    </div>
  );
}

function Takeover({ session, identity, dictionary, props }: { session: Session; identity: Identity; dictionary: TranslationDictionary; props: CharacterTakeoverProps }) {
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
  const ctx = useMemo(() => ({ characterId: props.record.id, campaignId: props.campaignId }), [props.record.id, props.campaignId]);
  const creatureName = useCreatureNames(Object.values(draft.items).some((item) => item.change.kind === 'companion'), props.lang);

  const problems = session.problems;
  const about = (problem: Problem): ProblemText => describeProblem(problem.issue, session.issues, session.offer.resolved, labels, dictionary, props.lang);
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

  // Progress is stored shortly after every decision
  useEffect(() => {
    const json = JSON.stringify(draft);
    if (json === savedJson.current || sending) return;
    const timer = window.setTimeout(() => {
      setSaving(true);
      write(draft, 'draft')
        .catch((err) => {
          console.error('[takeover] Saving the progress failed:', err);
          setNotice({ tone: 'danger', message: t.saveFailed });
        })
        .finally(() => setSaving(false));
    }, SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [draft, write, sending, t.saveFailed]);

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
      else items[itemKey] = { id: current.items[itemKey]?.id ?? newItemId(), key: itemKey, label: about(problem).text.slice(0, PROPOSAL_LIMITS.label), change, comment };
      return { ...current, items };
    });
  };

  const send = async () => {
    setSending(true);
    setNotice(null);
    try {
      const proposal = toProposal(draft);
      const pendingRefs = proposal.items.flatMap((item) =>
        (item.change.kind === 'field' || item.change.kind === 'pick') && session.offer.pending.has(item.change.to) ? [item.change.to] : [],
      );
      await unlockForCharacter(props.campaignId, session.keys, identity, session.context, props.record.id, pendingRefs);
      await write(draft, 'sent');
      showToast(t.sent);
    } catch (err) {
      console.error('[takeover] Sending failed:', err);
      setNotice({ tone: 'danger', message: t.sendFailed });
    } finally {
      setSending(false);
    }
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
    return (
      <li key={item.id} className="rounded-lg border border-line-subtle bg-surface px-3 py-2 space-y-1">
        <p className="text-xs text-fg-muted">{item.label || (step && changeTitle(step, session.offer.content, labels, dictionary))}</p>
        <p className="text-sm text-fg">{changeLabel(item.change, step, labels, session, dictionary, creatureName)}</p>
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

  const steps: WizardStep<Draft>[] = [
    ...problems.map((problem, index): WizardStep<Draft> => {
      const target = targets.get(problemKey(problem)) ?? { kind: 'note' };
      return {
        key: `p${index}`,
        label: about(problem).title.slice(0, 80),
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
            t={t}
            dictionary={dictionary}
            clearSearch={dictionary.ui.clearSearch}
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
          <WizardStepHeader title={onlyKept ? t.done : t.sendTitle} description={onlyKept ? t.allKept : t.sendText} />
          {opened?.status === 'sent' && <Alert tone="info">{t.waitingForPlayer}</Alert>}
          {opened?.staleAnswers && <Alert tone="info">{t.staleAnswers}</Alert>}
          {acceptedItems.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-sm font-semibold text-fg">{t.acceptedPoints}</h3>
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
          {!onlyKept && <TextField label={t.message} value={draft.message} rows={3} maxLength={PROPOSAL_LIMITS.message} onChange={(message) => setDraft((current) => ({ ...current, message }))} />}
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

  const statusText = showSaving ? t.saving : opened ? formatMessage(t.status[opened.status], {}) : t.notSaved;

  return (
    <Wizard
      title={formatMessage(t.title, { name: session.characterName || dictionary.characters.card.unnamed })}
      subtitle={formatMessage(t.subtitle, { player: props.record.owner.name })}
      icon="users"
      steps={steps}
      data={draft}
      onUpdate={(patch) => setDraft((current) => ({ ...current, ...patch }))}
      labels={dictionary.wizard}
      submitLabel={onlyKept ? t.done : opened?.status === 'draft' || !opened ? t.send : t.sendAgain}
      submittingLabel={t.sending}
      isSubmitting={sending}
      onSubmit={() => (onlyKept ? window.location.assign(props.playersHref) : void send())}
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
  );
}

function Loader({ identity, dictionary, props }: { identity: Identity; dictionary: TranslationDictionary; props: CharacterTakeoverProps }) {
  const t = dictionary.takeover;
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  useEffect(() => {
    let active = true;
    openSession(props, identity, t)
      .then((next) => active && setLoad(next))
      .catch((err) => {
        console.error('[takeover] Loading failed:', err);
        if (active) setLoad({ kind: 'failed', message: t.loadFailed });
      });
    return () => {
      active = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the page decides the character; reload to see a new state
  }, [identity]);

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
  if (load.session.problems.length === 0 && !load.session.opened) {
    return (
      <div className="max-w-xl mx-auto my-10 space-y-4">
        <Alert tone="success">{t.noProblems}</Alert>
        <BackLink labels={dictionary.ui} fallback={props.playersHref} />
      </div>
    );
  }
  return <Takeover session={load.session} identity={identity} dictionary={dictionary} props={props} />;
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
