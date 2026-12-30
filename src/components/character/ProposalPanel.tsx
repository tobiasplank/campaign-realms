/**
 * The DM's proposal for one's own character (plan section 7.11, phase 10c).
 * Every point shows what changes on the sheet (before and after, from the
 * rules engine), the player accepts or declines it with an optional
 * comment. Sending applies the accepted points as a new revision of the
 * sheet, written and signed by the player's own client, and returns the
 * answers to the DM. Then the normal DM approval follows. An answered
 * proposal is gone from this page; DM roles still read it on the character's page.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import SegmentedControl from '../base/SegmentedControl';
import TextField from '../base/TextField';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/characterEdits';
import '../../i18n/parts/characters';
import '../../i18n/parts/characterWizard';
import type { Identity } from '../../lib/crypto/identity';
import { keptAnswers, proposalNow, type DraftAnswer } from '../../lib/characters/keptAnswers';
import { answerProposal, fetchProposal, openProposalAsOwner, ProposalError, type OpenProposal } from '../../lib/characters/proposals';
import { createCheckpoint, fetchOwnCharacters, newSectionHandle, openOwnSection, saveSection, saveSectionWithLog, CharacterApiError } from '../../lib/characters/client';
import { describeProblem } from '../campaign/players/problemText';
import { issueHref } from '../../lib/characters/wizardChecklist';
import { reportSheetSave } from './logReport';
import { deriveCharacterSheet } from '../../lib/rules/srd521/derive';
import { acceptedCompanions, acceptedProfile, acceptedStory, applyAccepted, changesBuild, patchProfile, PROPOSAL_LIMITS, PROPOSAL_VERSION, type ProfilePatch, type ProposalItem } from '../../lib/rules/srd521/proposals';
import { useCreatureNames } from './sheet/useCreatureNames';
import { collectReferences } from '../../lib/rules/srd521/references';
import { pruneChoices, resolveBuild } from '../../lib/rules/srd521/choices';
import type { RulesContent } from '../../lib/rules/srd521/content';
import type { CharacterBuild } from '../../lib/rules/srd521/types';
import { isEmptyProfile, SECTION_VERSION, STORY_FIELDS, type CharacterSheetSection, type CharacterStorySection, type StoryField } from '../../lib/rules/srd521/parse';
import { increasesMisfit } from '../../lib/rules/srd521/increases';
import { characterProblems, isAsked } from '../../lib/rules/srd521/problems';
import { validateResolved, type RulesOptions } from '../../lib/rules/srd521/validate';
import { withoutAllowed } from '../../lib/characters/allowances';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { PROPOSAL_HASH } from '../../lib/characters/paths';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import AskedPoint from './AskedPoint';
import DifferenceTable from './DifferenceTable';
import IncreaseQuestions from './IncreaseQuestions';
import type { RulesLabels } from './labels';
import { useAllowances } from './useAllowances';
import { increaseAction, useIncreases } from './useIncreases';
import { profileFact } from './sheet/profileFacts';
import { changeTitle, describeChange, profilePatchFacts, proposalSteps, sheetDifferences, stepBuilds, type Difference, type ItemStep } from './proposalText';
import styles from '../../styles/increase.late.css?url';

// The rows of IncreaseQuestions.tsx
export { styles };

interface ProposalPanelProps {
  characterId: string;
  campaignId: string;
  identity: Identity;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  lang: string;
  /** Where the player changes the sheet, for points the DM leaves to them */
  editHref: string;
  /** Limits of the campaign the sheet is checked with */
  options: RulesOptions;
  /** In a campaign the DM approves the changed sheet */
  needsApproval: boolean;
  /** Names the points an open proposal shows (`code|path`), so the sheet doesn't show them twice */
  onPoints: (keys: ReadonlySet<string>) => void;
  /** Called after the accepted points were written */
  onApplied: () => void;
}

/** Writes accepted story texts and profile facts into the own story; everything else in it stays */
async function saveStoryTexts(characterId: string, texts: Partial<Record<StoryField, string>>, facts: ProfilePatch, identity: Identity): Promise<void> {
  const record = (await fetchOwnCharacters()).find((candidate) => candidate.id === characterId);
  if (!record) throw new Error('character-missing');
  const stored = record.sections.story;
  const opened = stored ? await openOwnSection(characterId, 'story', stored, identity) : null;
  // A story that can't be opened is never replaced by an empty one
  if (opened && !opened.ok) throw new Error('story-locked');
  const story: CharacterStorySection = opened?.value ?? { version: SECTION_VERSION, fields: Object.fromEntries(STORY_FIELDS.map((field) => [field, ''])) as Record<StoryField, string> };
  const { profile: former, ...rest } = story;
  const profile = patchProfile(former, facts);
  await saveSection(characterId, 'story', { ...rest, fields: { ...story.fields, ...texts }, ...(isEmptyProfile(profile) ? {} : { profile }) }, opened?.handle ?? newSectionHandle(record.keyVersion), identity);
}

/** A stored section with its handle (the sheet is the base the accepted points apply to) */
async function loadOwnSection<S extends 'sheet' | 'card' | 'story'>(characterId: string, section: S, identity: Identity) {
  const records = await fetchOwnCharacters().catch((err: unknown) => {
    console.error('[characters] Loading own characters failed:', err);
    return [];
  });
  const record = records.find((candidate) => candidate.id === characterId);
  const stored = record?.sections[section];
  if (!stored) return null;
  const opened = await openOwnSection(characterId, section, stored, identity);
  return opened.ok ? opened : null;
}

export default function ProposalPanel({ characterId, campaignId, identity, content, labels, dictionary, lang, editHref, options, needsApproval, onPoints, onApplied }: ProposalPanelProps) {
  const t = dictionary.proposals;
  const ctx = useMemo(() => ({ characterId, campaignId }), [characterId, campaignId]);
  const [opened, setOpened] = useState<OpenProposal | null>(null);
  const [sheet, setSheet] = useState<CharacterSheetSection | null>(null);
  const [story, setStory] = useState<CharacterStorySection | null>(null);
  const [answers, setAnswers] = useState<Record<string, DraftAnswer>>({});
  /** The build before and after this page wrote its answers: sending again after a failure starts from the former one */
  const written = useRef<{ before: CharacterBuild; after: string } | null>(null);
  const [busy, setBusy] = useState(false);
  /** Which of the two buttons of a single proposal was pressed */
  const [sending, setSending] = useState<boolean | null>(null);
  /** The proposal is on the sheet, but the DM doesn't have the answer yet */
  const [unanswered, setUnanswered] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Links from "Needs you" open it at once, only the first time */
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const look = () => {
      if (window.location.hash !== PROPOSAL_HASH) return;
      // Only once: closed, it stays closed after a reload too
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
      setShown(true);
    };
    look();
    // The notification opened on this very page only changes the end of the address
    window.addEventListener('hashchange', look);
    return () => window.removeEventListener('hashchange', look);
  }, []);
  const creatureName = useCreatureNames(Boolean(opened?.proposal.items.some((item) => item.change.kind === 'companion')), lang);

  /** Loads overlap: an answer that was asked for later is never replaced by an older one */
  const turns = useRef({ asked: 0, shown: 0 });
  const stands = useRef(false);
  const load = useCallback(async () => {
    const turn = ++turns.current.asked;
    try {
      const response = await fetchProposal(campaignId, characterId);
      const status = response.proposal?.status;
      const next = status === 'sent' ? await openProposalAsOwner(response, ctx, identity) : null;
      if (turn < turns.current.shown) return;
      turns.current.shown = turn;
      setOpened(next);
      stands.current = next !== null;
      onPoints(new Set((next?.proposal.items ?? []).flatMap((item) => (item.key ? [item.key] : []))));
      if (next) setAnswers((held) => keptAnswers(next.proposal.items, held, next.answers?.answers ?? []));
      // Sent, perhaps from another device. One the DM took back may return, and what was begun with it
      else if (status === 'answered') setAnswers({});
    } catch (err) {
      // What stands here stays, with the answers begun
      console.error('[proposals] Loading the proposal failed:', err);
      // Its points stand there as well; only without it the sheet has to show them
      if (!stands.current) onPoints(new Set());
    }
  }, [campaignId, characterId, ctx, identity, onPoints]);

  useEffect(() => {
    void load();
  }, [load]);
  useRealtime(campaignId, ['character_proposals'], () => void load(), { throttleMs: 1500 });

  useEffect(() => {
    if (!opened) return;
    let active = true;
    loadOwnSection(characterId, 'sheet', identity)
      .then((result) => active && result && setSheet(result.value))
      .catch((err) => console.error('[proposals] Opening the sheet failed:', err));
    if (opened.proposal.items.some((item) => item.change.kind === 'story' || item.change.kind === 'profile')) {
      loadOwnSection(characterId, 'story', identity)
        .then((result) => active && setStory(result?.value ?? null))
        .catch((err) => console.error('[proposals] Opening the story failed:', err));
    }
    return () => {
      active = false;
    };
  }, [opened, characterId, identity]);

  const items = opened?.proposal.items;
  const base = sheet?.build ?? null;
  // Every item starts from the ones before it that aren't declined
  const declined = Object.entries(answers).flatMap(([id, answer]) => (answer.accepted === false ? [id] : [])).join(' ');
  const steps = useMemo<Map<string, ItemStep>>(() => {
    const out = new Set(declined.split(' '));
    return new Map(base && items ? proposalSteps(base, items, (id) => out.has(id)).map((step) => [step.item.id, step]) : []);
  }, [base, items, declined]);
  const texts = { dictionary, labels, creatureName, lang };
  const checked = useMemo(() => {
    if (!base) return null;
    const resolved = resolveBuild(base, content);
    const issues = validateResolved(resolved, content, options);
    return { resolved, issues, problems: characterProblems(resolved, issues, content) };
  }, [base, content, options]);

  // For a point the DM left to the player
  const question = useIncreases(checked?.resolved ?? null);
  const { points: allowedPoints } = useAllowances();

  if (!opened) return null;
  /** The build with the accepted points; what a replaced class, species, background or choice had opened goes with it, as in the wizard */
  const buildWith = (start: CharacterBuild, accepted: ReadonlySet<string>, bonus: CharacterBuild['backgroundBonus'] | null): CharacterBuild => {
    const applied = applyAccepted(start, opened.proposal, accepted);
    const replaces = opened.proposal.items.some(({ id, change }) => accepted.has(id) && (change.kind === 'field' || change.kind === 'choice'));
    const build = replaces ? pruneChoices(applied, content) : applied;
    return bonus ? { ...build, backgroundBonus: bonus } : build;
  };
  /** The proposal or the choice was made for another background or other scores than the sheet has now */
  const misfit = (start: CharacterBuild, build: CharacterBuild): boolean => {
    const after = resolveBuild(build, content);
    return increasesMisfit(resolveBuild(start, content), after, withoutAllowed(validateResolved(after, content, options), after, allowedPoints));
  };
  const isIncrease = (item: ProposalItem) => item.change.kind === 'background-bonus';
  /** Points about the increases that no longer fit today's sheet, with everything else that isn't declined */
  const outdated = new Set(
    base ? opened.proposal.items.filter((item) => isIncrease(item) && misfit(base, buildWith(base, new Set(opened.proposal.items.flatMap(({ id }) => (id === item.id || answers[id]?.accepted !== false ? [id] : []))), null))).map(({ id }) => id) : [],
  );
  /** A point of the check the DM left to the player */
  const asksFor = (item: ProposalItem): string | null => (item.change.kind === 'note' && item.key?.includes('|') ? item.key : null);
  const problemOf = (key: string) => checked?.problems.find((problem) => isAsked(problem, [key])) ?? null;
  const asksIncreases = (item: ProposalItem) => asksFor(item)?.endsWith('|backgroundBonus') === true;
  /** Solving a point is its answer; other points take the player's choice */
  const decisionOf = (item: ProposalItem): boolean | null => {
    const answer = answers[item.id]?.accepted ?? null;
    const key = asksFor(item);
    if (answer && outdated.has(item.id)) return null;
    if (key === null || answer === false) return answer;
    if (!checked) return null;
    return !problemOf(key) || (asksIncreases(item) && question.value !== null) || null;
  };
  const { items: points } = opened.proposal;
  const allDecided = points.every((item) => decisionOf(item) !== null);
  const onlyAsked = points.every((item) => asksFor(item) !== null);
  // The increases the player chose here, once that point is answered
  const solution = points.some((item) => asksIncreases(item) && decisionOf(item) === true && problemOf(item.key ?? '')) ? question.value : null;

  /** Opens the step of the wizard where the point is changed */
  const editLink = (item: ProposalItem, step: ItemStep | undefined): string => {
    const [code, path] = item.key?.split('|') ?? [];
    return code && path && step ? issueHref(editHref, { severity: 'error', code, path }, resolveBuild(step.before, content)) : editHref;
  };

  const differencesOf = (step: ItemStep | undefined): Difference[] => {
    if (!step) return [];
    const { change } = step.item;
    if (change.kind === 'profile') {
      return profilePatchFacts(change.profile, dictionary).map(({ key, label, value }) => ({ label, before: profileFact(story, key, dictionary)[1] || t.storyEmpty, after: value || t.storyEmpty }));
    }
    if (change.kind === 'alignment') {
      const { alignment } = step.before;
      return [{ label: dictionary.characters.review.fields.alignment, before: dictionary.rules.alignments[alignment ?? 'none'], after: dictionary.rules.alignments[change.to] }];
    }
    if (!changesBuild(change)) return [];
    return sheetDifferences(deriveCharacterSheet(step.before, content), deriveCharacterSheet(step.after, content), labels, dictionary);
  };

  // One proposal needs no list of answers: its two buttons decide and send at once
  const direct = points.length === 1 && !onlyAsked;

  const submit = async (decision?: boolean) => {
    if (!sheet) return;
    const isAccepted = (item: ProposalItem): boolean => decision ?? decisionOf(item) === true;
    setSending(decision ?? null);
    setBusy(true);
    setError(null);
    try {
      // Before anything is written: the DM may have changed or taken back what stands here
      const response = await fetchProposal(campaignId, characterId);
      const status = response.proposal?.status;
      const fresh = status === 'sent' ? await openProposalAsOwner(response, ctx, identity) : null;
      const now = proposalNow(opened, status, fresh);
      if (!fresh || now !== 'same') {
        await load();
        if (now === 'changed') setError(t.proposalChanged);
        else showToast(now === 'answered' ? t.answeredBefore : t.takenBack, 'info');
        return;
      }
      const accepted = new Set(points.flatMap((item) => (isAccepted(item) ? [item.id] : [])));
      const changes = opened.proposal.items.flatMap((item) => (accepted.has(item.id) ? [item.change] : []));
      // The latest stored revision, in case the player edited meanwhile
      const current = solution || changes.some((change) => changesBuild(change) || change.kind === 'companion') ? await loadOwnSection(characterId, 'sheet', identity) : null;
      const stored = current?.value.build ?? null;
      const start = stored && written.current?.after === JSON.stringify(stored) ? written.current.before : stored;
      const build = start && buildWith(start, accepted, solution);
      // Before anything is written: the background may have changed since the proposal or the choice
      if (current && start && build && (solution || changes.some(({ kind }) => kind === 'background-bonus')) && misfit(start, build)) {
        // Today's sheet shows which point no longer fits; an own choice stands there unchanged
        setSheet(current.value);
        if (solution) setError(t.changedMeanwhile);
        return;
      }
      const storyTexts = acceptedStory(opened.proposal, accepted);
      const facts = acceptedProfile(opened.proposal, accepted);
      // Once per answer: a second try keeps the state before the first
      if ((accepted.size > 0 || solution) && !written.current) await createCheckpoint(characterId, 'before_change');
      if (Object.keys(storyTexts).length + Object.keys(facts).length > 0) {
        await saveStoryTexts(characterId, storyTexts, facts, identity);
        setUnanswered(true);
      }
      if (solution || changes.some((change) => changesBuild(change) || change.kind === 'companion')) {
        if (!current || !start || !build) throw new CharacterApiError(422, t.applyFailed);
        const references = collectReferences(build, content, current.value.references);
        const { references: _previous, companions: previousCompanions, ...rest } = current.value;
        // Companions the DM assigned join the list; the item id becomes the companion id
        const companions = acceptedCompanions(previousCompanions ?? [], opened.proposal, accepted);
        const value: CharacterSheetSection = {
          ...rest,
          build,
          ...(Object.keys(references).length > 0 ? { references } : {}),
          ...(companions.length > 0 ? { companions } : {}),
        };
        const { logId } = await saveSectionWithLog(characterId, 'sheet', value, current.handle, identity);
        written.current = { before: start, after: JSON.stringify(build) };
        setUnanswered(true);
        // The card shows class, species and level in lists
        const card = await loadOwnSection(characterId, 'card', identity);
        // The DM proposed the changes: the log shows what the player took over
        await reportSheetSave({
          campaignId,
          logId,
          identity,
          characterName: card?.value.name ?? null,
          before: current.value,
          after: value,
          content,
          labels,
          dictionary,
          options: { maxLevel: value.build.level },
          conform: null,
          allowed: allowedPoints,
        });
        if (card) {
          const resolved = resolveBuild(build, content);
          const summary = {
            ...card.value,
            classLabel: labels.classes(resolved.classes.map((cls) => ({ ref: cls.entry.ref, level: cls.level }))),
            speciesLabel: resolved.species ? labels.text(resolved.species.name) : '',
            level: build.level,
          };
          if (JSON.stringify(summary) !== JSON.stringify(card.value)) await saveSection(characterId, 'card', summary, card.handle, identity);
        }
      }
      await answerProposal(
        ctx,
        fresh,
        { version: PROPOSAL_VERSION, answers: opened.proposal.items.map((item) => ({ id: item.id, accepted: isAccepted(item), comment: answers[item.id]?.comment ?? '' })) },
        identity,
      );
      setUnanswered(false);
      showToast(t.answered);
      onApplied();
      await load();
    } catch (err) {
      console.error('[proposals] Answering failed:', err);
      // Changed while the answers were written: the next try starts from the state before them
      const refused = err instanceof ProposalError && err.status === 409;
      if (refused) await load();
      setError(refused ? t.proposalChanged : err instanceof CharacterApiError && err.status !== 500 ? err.message : t.applyFailed);
    } finally {
      setBusy(false);
    }
  };

  const title = onlyAsked ? dictionary.characters.fixes.title : t.heading;
  const footer = direct ? (
        <>
          {/* Once the change is on the sheet, only the answer is left to send */}
          <Button busy={busy && sending === false} disabled={busy || !sheet || unanswered} onClick={() => void submit(false)}>
            {points[0].change.kind === 'note' ? t.wontDo : t.decline}
          </Button>
          <Button variant="primary" busy={busy && sending === true} disabled={busy || !sheet || outdated.size > 0} onClick={() => void submit(true)}>
            {points[0].change.kind === 'note' ? t.willDo : t.accept}
          </Button>
        </>
  ) : (
        <>
          {onlyAsked && solution && needsApproval && <span className="text-sm text-fg-secondary">{dictionary.characters.fixes.approvalNote}</span>}
          {points.some((item) => asksFor(item) === null) && points.length > 1 && (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => setAnswers((current) => Object.fromEntries(points.map((item) => [item.id, { accepted: asksFor(item) === null ? true : (current[item.id]?.accepted ?? null), comment: current[item.id]?.comment ?? '', about: current[item.id]?.about ?? '' }])))}
            >
              {t.acceptAll}
            </Button>
          )}
          <Button variant="primary" busy={busy} disabled={!allDecided || !sheet} onClick={() => void submit()}>
            {points.length === 1 && solution ? increaseAction(question, labels, dictionary, lang) : t.submit}
          </Button>
        </>
  );

  return (
    <>
      <Alert title={title} icon={onlyAsked ? 'alert-circle' : 'message-square'} action={<Button onClick={() => setShown(true)}>{t.look}</Button>}>
        {points.length === 1 ? t.waitsOne : formatMessage(t.waits, { count: points.length })}
      </Alert>
      <Dialog open={shown} title={title} onClose={() => !busy && setShown(false)} closeLabel={dictionary.ui.close} footer={footer}>
      <div className="space-y-4">
      {opened.proposal.message && <p className="font-serif text-lg leading-snug text-fg italic whitespace-pre-line">{opened.proposal.message}</p>}
      <p className="text-sm text-fg-secondary">{onlyAsked ? t.asked : points.length === 1 ? t.textOne : t.text}</p>
      {error && <Alert tone="danger">{error}</Alert>}
      <ol className="realm-list-rule">
        {opened.proposal.items.map((item) => {
          const answer = answers[item.id] ?? { accepted: null, comment: '', about: '' };
          const step = steps.get(item.id);
          const differences = differencesOf(step);
          const { change } = item;
          const key = asksFor(item);
          if (key !== null) {
            const problem = problemOf(key);
            const about = problem && checked ? describeProblem(problem.issue, checked.issues, checked.resolved, labels, dictionary, lang, { kind: 'own' }) : null;
            return (
              <AskedPoint
                key={item.id}
                title={about?.headline ?? t.noChange}
                text={about ? [about.text, about.meaning].filter(Boolean).join(' ') : item.label}
                ask={item.comment}
                solved={checked !== null && problem === null}
                declined={answer.accepted === false}
                comment={answer.comment}
                editHref={!asksIncreases(item) ? editLink(item, step) : question.stuck ? `${editHref}?step=${question.stuck.step}` : null}
                t={t}
                onDecline={(next) => setAnswers((current) => ({ ...current, [item.id]: { ...answer, accepted: next ? false : null } }))}
                onComment={(comment) => setAnswers((current) => ({ ...current, [item.id]: { ...answer, comment } }))}
              >
                {asksIncreases(item) && checked && <IncreaseQuestions question={question} labels={labels} dictionary={dictionary} lang={lang} />}
              </AskedPoint>
            );
          }
          // What the point is about, as the sheet stands today
          const about = item.key?.includes('|') && checked ? problemOf(item.key) : undefined;
          const reason = about && checked ? describeProblem(about.issue, checked.issues, checked.resolved, labels, dictionary, lang, { kind: 'own' }).text : about === null ? t.settled : item.label;
          return (
            <li key={item.id} className="space-y-3 py-5 first:pt-0">
              <div className="space-y-1">
                <h3 className="font-serif text-xl leading-tight font-medium text-heading">{step ? changeTitle(step, content, labels, dictionary) : reason}</h3>
                <p className="text-sm font-semibold text-fg">{describeChange(change, step ? stepBuilds(step, content) : [], texts)}</p>
                {step && reason && <p className="text-sm text-fg-secondary">{reason}</p>}
                {item.comment && <p className="font-serif text-lg leading-snug text-fg italic whitespace-pre-line">{item.comment}</p>}
                {change.kind === 'note' && (
                  <a className="realm-btn realm-btn--secondary -ml-2.5" href={editLink(item, step)}>
                    {t.editSheet}
                  </a>
                )}
              </div>
              {outdated.has(item.id) ? <Alert tone="warning">{t.outdated}</Alert> : <DifferenceTable differences={differences} t={t} />}
              {change.kind === 'story' && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <p className="text-2xs text-fg-secondary">{t.storyOwn}</p>
                    <p className="text-sm text-fg-secondary whitespace-pre-line">{story?.fields[change.field].trim() || t.storyEmpty}</p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-2xs text-fg-secondary">{t.storyProposed}</p>
                    <p className="text-sm text-fg whitespace-pre-line">{change.text.trim() || t.storyEmpty}</p>
                  </div>
                </div>
              )}
              {answer.again && (
                <p className="text-sm text-gold" role="status">
                  {t.changedSince}
                </p>
              )}
              <div className="space-y-3">
                {!direct && (
                  <SegmentedControl<'accept' | 'decline' | null>
                    label={t.decision}
                    value={answer.accepted === null ? null : answer.accepted ? 'accept' : 'decline'}
                    onChange={(value) => setAnswers((current) => ({ ...current, [item.id]: { ...answer, accepted: value === 'accept', again: undefined } }))}
                    options={[
                      { value: 'accept', label: change.kind === 'note' ? t.willDo : t.accept },
                      { value: 'decline', label: change.kind === 'note' ? t.wontDo : t.decline },
                    ]}
                  />
                )}
                  <TextField
                    label={t.comment}
                    value={answer.comment}
                    maxLength={PROPOSAL_LIMITS.comment}
                    onChange={(comment) => setAnswers((current) => ({ ...current, [item.id]: { ...answer, comment } }))}
                  />
              </div>
            </li>
          );
        })}
      </ol>
      </div>
      </Dialog>
    </>
  );
}
