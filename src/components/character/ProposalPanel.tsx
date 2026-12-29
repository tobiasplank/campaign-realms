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
import Icon from '../base/Icon';
import SegmentedControl from '../base/SegmentedControl';
import TextField from '../base/TextField';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characterEdits';
import '../../i18n/parts/characters';
import type { Identity } from '../../lib/crypto/identity';
import { keptAnswers, proposalNow, type DraftAnswer } from '../../lib/characters/keptAnswers';
import { answerProposal, fetchProposal, openProposalAsOwner, ProposalError, type OpenProposal } from '../../lib/characters/proposals';
import { createCheckpoint, fetchOwnCharacters, newSectionHandle, openOwnSection, saveSection, saveSectionWithLog, CharacterApiError } from '../../lib/characters/client';
import { reportSheetSave } from './logReport';
import { deriveCharacterSheet } from '../../lib/rules/srd521/derive';
import { acceptedCompanions, acceptedProfile, acceptedStory, applyAccepted, changesBuild, patchProfile, PROPOSAL_LIMITS, PROPOSAL_VERSION, type ProfilePatch } from '../../lib/rules/srd521/proposals';
import { useCreatureNames } from './sheet/useCreatureNames';
import { collectReferences } from '../../lib/rules/srd521/references';
import { pruneChoices, resolveBuild } from '../../lib/rules/srd521/choices';
import type { RulesContent } from '../../lib/rules/srd521/content';
import type { CharacterBuild } from '../../lib/rules/srd521/types';
import { isEmptyProfile, SECTION_VERSION, STORY_FIELDS, type CharacterSheetSection, type CharacterStorySection, type StoryField } from '../../lib/rules/srd521/parse';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { showToast } from '../../lib/ui/toast';
import type { RulesLabels } from './labels';
import { profileFact } from './sheet/profileFacts';
import { changeTitle, describeChange, profilePatchFacts, proposalSteps, sheetDifferences, stepBuilds, type Difference, type ItemStep } from './proposalText';

interface ProposalPanelProps {
  characterId: string;
  campaignId: string;
  identity: Identity;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  lang: string;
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

export default function ProposalPanel({ characterId, campaignId, identity, content, labels, dictionary, lang, onApplied }: ProposalPanelProps) {
  const t = dictionary.proposals;
  const ctx = useMemo(() => ({ characterId, campaignId }), [characterId, campaignId]);
  const [opened, setOpened] = useState<OpenProposal | null>(null);
  const [sheet, setSheet] = useState<CharacterSheetSection | null>(null);
  const [story, setStory] = useState<CharacterStorySection | null>(null);
  const [answers, setAnswers] = useState<Record<string, DraftAnswer>>({});
  /** The build before and after this page wrote its answers: sending again after a failure starts from the former one */
  const written = useRef<{ before: CharacterBuild; after: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const creatureName = useCreatureNames(Boolean(opened?.proposal.items.some((item) => item.change.kind === 'companion')), lang);

  /** Loads overlap: an answer that was asked for later is never replaced by an older one */
  const turns = useRef({ asked: 0, shown: 0 });
  const load = useCallback(async () => {
    const turn = ++turns.current.asked;
    try {
      const response = await fetchProposal(campaignId, characterId);
      const status = response.proposal?.status;
      const next = status === 'sent' ? await openProposalAsOwner(response, ctx, identity) : null;
      if (turn < turns.current.shown) return;
      turns.current.shown = turn;
      setOpened(next);
      if (next) setAnswers((held) => keptAnswers(next.proposal.items, held, next.answers?.answers ?? []));
      // Sent, perhaps from another device. One the DM took back may return, and what was begun with it
      else if (status === 'answered') setAnswers({});
    } catch (err) {
      // What stands here stays, with the answers begun
      console.error('[proposals] Loading the proposal failed:', err);
    }
  }, [campaignId, characterId, ctx, identity]);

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
  const texts = { dictionary, labels, creatureName };

  if (!opened) return null;
  const allDecided = opened.proposal.items.every((item) => answers[item.id]?.accepted !== null && answers[item.id]?.accepted !== undefined);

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

  const submit = async () => {
    if (!sheet) return;
    setBusy(true);
    setError(null);
    try {
      // Before anything is written: the DM may have changed or taken back what stands here
      const response = await fetchProposal(campaignId, characterId);
      const status = response.proposal?.status;
      const current = status === 'sent' ? await openProposalAsOwner(response, ctx, identity) : null;
      const now = proposalNow(opened, status, current);
      if (!current || now !== 'same') {
        await load();
        if (now === 'changed') setError(t.changedMeanwhile);
        else showToast(now === 'answered' ? t.answeredBefore : t.takenBack, 'info');
        return;
      }
      const accepted = new Set(Object.entries(answers).flatMap(([id, answer]) => (answer.accepted ? [id] : [])));
      const storyTexts = acceptedStory(opened.proposal, accepted);
      const facts = acceptedProfile(opened.proposal, accepted);
      // Once per answer: a second try keeps the state before the first
      if (accepted.size > 0 && !written.current) await createCheckpoint(characterId, 'before_change');
      if (Object.keys(storyTexts).length + Object.keys(facts).length > 0) await saveStoryTexts(characterId, storyTexts, facts, identity);
      const changes = opened.proposal.items.flatMap((item) => (accepted.has(item.id) ? [item.change] : []));
      if (changes.some((change) => changesBuild(change) || change.kind === 'companion')) {
        // The latest stored revision, in case the player edited meanwhile
        const held = await loadOwnSection(characterId, 'sheet', identity);
        if (!held) throw new CharacterApiError(422, t.applyFailed);
        const stored = held.value.build;
        const start = written.current && written.current.after === JSON.stringify(stored) ? written.current.before : stored;
        const applied = applyAccepted(start, opened.proposal, accepted);
        // What a replaced class, species, background or choice had opened goes with it, as in the wizard
        const build = changes.some((change) => change.kind === 'field' || change.kind === 'choice') ? pruneChoices(applied, content) : applied;
        const references = collectReferences(build, content, held.value.references);
        const { references: _previous, companions: previousCompanions, ...rest } = held.value;
        // Companions the DM assigned join the list; the item id becomes the companion id
        const companions = acceptedCompanions(previousCompanions ?? [], opened.proposal, accepted);
        const value: CharacterSheetSection = {
          ...rest,
          build,
          ...(Object.keys(references).length > 0 ? { references } : {}),
          ...(companions.length > 0 ? { companions } : {}),
        };
        const { logId } = await saveSectionWithLog(characterId, 'sheet', value, held.handle, identity);
        written.current = { before: start, after: JSON.stringify(build) };
        // The card shows class, species and level in lists
        const card = await loadOwnSection(characterId, 'card', identity);
        // The DM proposed the changes: the log shows what the player took over
        await reportSheetSave({
          campaignId,
          logId,
          identity,
          characterName: card?.value.name ?? null,
          before: held.value,
          after: value,
          content,
          labels,
          dictionary,
          options: { maxLevel: value.build.level },
          conform: null,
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
        current,
        { version: PROPOSAL_VERSION, answers: opened.proposal.items.map((item) => ({ id: item.id, accepted: answers[item.id]?.accepted === true, comment: answers[item.id]?.comment ?? '' })) },
        identity,
      );
      showToast(t.answered);
      onApplied();
      await load();
    } catch (err) {
      console.error('[proposals] Answering failed:', err);
      // Changed while the answers were written: the next try starts from the state before them
      const refused = err instanceof ProposalError && err.status === 409;
      if (refused) await load();
      setError(refused ? t.changedMeanwhile : err instanceof CharacterApiError && err.status !== 500 ? err.message : t.applyFailed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-4 p-5 rounded-xl border border-line-gold realm-surface" aria-labelledby="proposal-heading">
      <div className="space-y-1">
        <h2 id="proposal-heading" className="flex items-center gap-2 font-serif text-lg font-bold text-heading">
          <Icon name="message-square" className="text-gold" />
          {t.heading}
        </h2>
        <p className="text-sm text-fg-secondary">{t.text}</p>
      </div>
      {opened.proposal.message && <p className="text-sm text-fg whitespace-pre-line rounded-lg bg-surface-sunken p-3">{opened.proposal.message}</p>}
      {error && <Alert tone="danger">{error}</Alert>}
      <ol className="space-y-3">
        {opened.proposal.items.map((item) => {
          const answer = answers[item.id] ?? { accepted: null, comment: '', about: '' };
          const step = steps.get(item.id);
          const differences = differencesOf(step);
          const { change } = item;
          return (
            <li key={item.id} className="rounded-lg border border-line-subtle bg-surface-sunken p-3 space-y-3">
              <div className="space-y-1">
                <p className="text-xs text-fg-muted">{item.label || (step && changeTitle(step, content, labels, dictionary))}</p>
                <p className="text-sm font-semibold text-fg">{describeChange(change, step ? stepBuilds(step, content) : [], texts)}</p>
                {item.comment && <p className="text-xs text-fg-secondary whitespace-pre-line">{item.comment}</p>}
              </div>
              {differences.length > 0 && (
                <table className="w-full text-xs max-sm:block sm:table-fixed">
                  <thead className="max-sm:block">
                    <tr className="text-left text-fg-muted max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-3">
                      <th className="font-medium py-1 pr-2 sm:w-1/4 max-sm:sr-only">{t.effect}</th>
                      <th className="font-medium py-1 pr-2">{t.before}</th>
                      <th className="font-medium py-1">{t.after}</th>
                    </tr>
                  </thead>
                  <tbody className="max-sm:block">
                    {differences.map((difference) => (
                      <tr key={difference.label} className="border-t border-line-subtle max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-3">
                        <td className="py-1 pr-2 align-top break-words text-fg-secondary max-sm:col-span-2 max-sm:pb-0">{difference.label}</td>
                        <td className="py-1 pr-2 align-top break-words text-fg-muted">{difference.before}</td>
                        <td className="py-1 align-top break-words text-fg">{difference.after}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {change.kind === 'story' && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <p className="text-xs text-fg-muted">{t.storyOwn}</p>
                    <p className="text-sm text-fg-secondary whitespace-pre-line">{story?.fields[change.field].trim() || t.storyEmpty}</p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs text-fg-muted">{t.storyProposed}</p>
                    <p className="text-sm text-fg whitespace-pre-line">{change.text.trim() || t.storyEmpty}</p>
                  </div>
                </div>
              )}
              {answer.again && (
                <p className="text-xs text-warning" role="status">
                  {t.changedSince}
                </p>
              )}
              <div className="flex flex-wrap items-end gap-3">
                <SegmentedControl<'accept' | 'decline' | null>
                  label={t.decision}
                  value={answer.accepted === null ? null : answer.accepted ? 'accept' : 'decline'}
                  onChange={(value) => setAnswers((current) => ({ ...current, [item.id]: { ...answer, accepted: value === 'accept', again: undefined } }))}
                  options={[
                    { value: 'accept', label: t.accept },
                    { value: 'decline', label: t.decline },
                  ]}
                />
                <div className="flex-1 min-w-48">
                  <TextField
                    label={t.comment}
                    value={answer.comment}
                    maxLength={PROPOSAL_LIMITS.comment}
                    onChange={(comment) => setAnswers((current) => ({ ...current, [item.id]: { ...answer, comment } }))}
                  />
                </div>
              </div>
            </li>
          );
        })}
      </ol>
      <div className="flex flex-wrap justify-end gap-3">
        {opened.proposal.items.length > 1 && (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => setAnswers((current) => Object.fromEntries(opened.proposal.items.map((item) => [item.id, { accepted: true, comment: current[item.id]?.comment ?? '', about: current[item.id]?.about ?? '' }])))}
          >
            {t.acceptAll}
          </Button>
        )}
        <Button variant="primary" icon="check" busy={busy} disabled={!allDecided || !sheet} onClick={() => void submit()}>
          {t.submit}
        </Button>
      </div>
    </section>
  );
}
