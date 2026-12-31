/**
 * Level-up wizard (/characters/<public_id>/level-up, plan
 * 20261206_plan_level_up.md, section 5): leads through every new level one
 * after the other: the class that gains the level (with multiclassing),
 * what the level brings (features and values before and after), hit points
 * (fixed value or a roll) and the choices the level opens. The summary
 * saves the build as a new revision of the sheet and updates the card.
 *
 * The decisions live in a `LevelUpPlan`; the build is always derived from
 * the stored build plus the plan (`applyLevelUp`), so going back and
 * changing the class of an earlier level never leaves stale picks behind.
 * The plan is kept in sessionStorage until the level up is saved.
 */
import { withRules } from '../../base/withRules';
import { apiFetch } from '../../../lib/api/request';
import { EntryNotice } from '../../content/SrdNotice';
import { useEffect, useMemo, useRef, useState } from 'react';
import Alert from '../../base/Alert';
import Artwork from '../../base/Artwork';
import DetailDrawer from '../../base/DetailDrawer';
import BackLink from '../../base/BackLink';
import Icon from '../../base/Icon';
import NumberStepper from '../../base/NumberStepper';
import OptionCard from '../../base/OptionCard';
import RulesText from '../../base/RulesText';
import SegmentedControl from '../../base/SegmentedControl';
import Wizard, { type WizardNotice } from '../../base/wizard/Wizard';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import type { WizardStep } from '../../base/wizard/types';
import IdentityGate from '../../identity/IdentityGate';
import CampaignRulesGate from '../CampaignRulesGate';
import EditGate from '../EditGate';
import EditHold from '../EditHold';
import { LoadFailed } from '../SheetClosed';
import { useAllowances } from '../useAllowances';
import { withoutAllowed } from '../../../lib/characters/allowances';
import { AbilityGrid, CombatStats } from '../CharacterSheetView';
import { sheetDifferences } from '../proposalText';
import ChoiceSlots from '../wizard/ChoiceSlots';
import { useOptionPictures } from '../wizard/optionPictures';
import { isSlotOpen } from '../../../lib/characters/wizardChecklist';
import { rollDie } from '../wizard/StepContent';
import { RollStreamProvider, useRollStream } from '../../play/RollStream';
import type { CharacterDraft, StepProps } from '../wizard/types';
import { createRulesLabels, featureDescription, featureName, type RulesLabels } from '../labels';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/advancing';
import '../../../i18n/parts/base';
import '../../../i18n/parts/rollStream';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/checkpoints';
import '../../../i18n/parts/characterWizard';
import '../../../i18n/parts/identity';
import type { TranslationDictionary } from '../../../i18n/en';
import type { Identity } from '../../../lib/crypto/identity';
import type { CharacterRecord } from '../../../lib/characters/wire';
import { CharacterApiError, createCheckpoint, openOwnSection, saveSection, saveSectionWithLog, type SectionHandle, type SectionValues } from '../../../lib/characters/client';
import { reportSheetSave } from '../logReport';
import { characterPath } from '../../../lib/characters/paths';
import {
  applyLevelUp,
  changesBetween,
  earnedLevel,
  levelUpClassChoices,
  levelUpSwapSlots,
  withoutSwaps,
  type Advancement,
  type LevelUpChanges,
  type LevelUpHitPoints,
  type LevelUpPlan,
  type LevelUpValue,
} from '../../../lib/rules/srd521/advancement';
import { arr, int, obj, parseWire, record, str, type Parser } from '../../../lib/api/wire';
import { resolveBuild, type ResolvedBuild } from '../../../lib/rules/srd521/choices';
import { refKey, withCurrentRefs, type ContentSource, type RulesContent } from '../../../lib/rules/srd521/content';
import { deriveFromResolved } from '../../../lib/rules/srd521/derive';
import { averageHitDie, laterLevelDice, levelHitPoints } from '../../../lib/rules/srd521/hitPoints';
import { collectReferences } from '../../../lib/rules/srd521/references';
import { freePlacesAsHints } from '../../../lib/rules/srd521/problems';
import { preparedSpellSlots } from '../../../lib/rules/srd521/restChoices';
import { isComplete, MAX_LEVEL, validateResolved, type RulesOptions } from '../../../lib/rules/srd521/validate';
import type { CharacterBuild, ChoiceSlot, DerivedFeature } from '../../../lib/rules/srd521/types';
import { formatMessage } from '../../../lib/ui/format';
import { queueToast } from '../../../lib/ui/toast';
import type { PlayerAdvancement } from '../../../lib/campaign/rules';
import { useAdvancement } from '../../play/useAdvancement';
import SwapStep, { swapIncomplete } from './SwapStep';
import type { CharacterStanding } from '../../../lib/campaign/advancements';
import '../../../styles/sheet.css';

/** Campaign rules the level up follows */
export interface LevelUpCampaign {
  id: string;
  advancement: Advancement;
  playerAdvancement: PlayerAdvancement;
  multiclass: boolean;
  homebrew: boolean;
}

interface LevelUpWizardProps {
  lang: Locale;
  userId: string;
  sources: ContentSource[];
  record: CharacterRecord;
  campaign: LevelUpCampaign | null;
}

/** What the wizard edits: how many levels and the decisions for each */
interface LevelUpData {
  count: number;
  plan: LevelUpPlan;
}

interface Opened {
  card: { value: SectionValues['card']; handle: SectionHandle };
  sheet: { value: SectionValues['sheet']; handle: SectionHandle };
}

const storageKey = (record: CharacterRecord, revision: number) => `realm-level-up:${record.id}:${revision}`;

const hitPointChoice: Parser<LevelUpHitPoints> = (value, path) => (value === null || value === 'fixed' ? value : int(value, path));

/** The plan stored for this tab; a stale or edited one reads as none */
const parseStoredData = obj({
  count: int,
  plan: obj(
    { classes: arr(str), hitPoints: arr(hitPointChoice), choices: record(arr(str)) },
    { swaps: arr(obj({ level: int, slot: str, remove: str, add: str })) },
  ),
});

function loadStoredData(key: string): LevelUpData | null {
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    return parseWire(parseStoredData, value);
  } catch {
    return null;
  }
}

/** Fills the plan up to `count` levels: new levels go to the class of the level before */
function fitPlan(plan: LevelUpPlan, count: number, base: CharacterBuild): LevelUpPlan {
  const classes = plan.classes.slice(0, count);
  const hitPoints = plan.hitPoints.slice(0, count);
  while (classes.length < count) {
    classes.push(classes[classes.length - 1] ?? base.levelOrder?.[base.levelOrder.length - 1] ?? (base.class as string));
    hitPoints.push(null);
  }
  const swaps = plan.swaps?.filter((swap) => swap.level < count);
  return { ...plan, classes, hitPoints, ...(swaps ? { swaps } : {}) };
}

const sameList = (a: readonly string[] | undefined, b: readonly string[] | undefined) => JSON.stringify(a ?? []) === JSON.stringify(b ?? []);

/** One new level: the builds before and after it and what it brings */
interface LevelInfo {
  level: number;
  index: number;
  before: CharacterBuild;
  after: CharacterBuild;
  resolvedBefore: ResolvedBuild;
  resolvedAfter: ResolvedBuild;
  changes: LevelUpChanges;
}

function Editor({
  record,
  identity,
  content,
  dictionary,
  lang,
  campaign,
  opened,
  standing,
}: {
  standing: CharacterStanding | null;
  record: CharacterRecord;
  identity: Identity;
  content: RulesContent;
  dictionary: TranslationDictionary;
  lang: Locale;
  campaign: LevelUpCampaign | null;
  opened: Opened;
}) {
  const t = dictionary.levelUp;
  const base = useMemo(() => withCurrentRefs(opened.sheet.value.build, content), [opened, content]);
  const references = opened.sheet.value.references;
  const labels = useMemo(() => createRulesLabels(dictionary, lang, content, references), [dictionary, lang, content, references]);
  // XP and granted levels from the campaign's ledger (none outside a campaign: free)
  const earned = earnedLevel({ advancement: campaign?.advancement ?? 'free', xp: standing?.xp, grantedLevel: standing?.level ?? null, floor: base.level });
  const available = Math.max(0, Math.min(MAX_LEVEL, earned) - base.level);
  const multiclass = campaign ? campaign.multiclass : true;
  const key = storageKey(record, opened.sheet.handle.revision);

  const [data, setData] = useState<LevelUpData>(() => {
    const stored = loadStoredData(key);
    const count = Math.min(Math.max(stored?.count ?? 1, 1), Math.max(available, 1));
    return { count, plan: fitPlan(stored?.plan ?? { classes: [], hitPoints: [], choices: {} }, count, base) };
  });
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<WizardNotice | null>(null);
  const [detail, setDetail] = useState<DerivedFeature | null>(null);
  const saved = useRef(false);

  useEffect(() => {
    if (!saved.current) window.sessionStorage.setItem(key, JSON.stringify(data));
  }, [key, data]);

  const update = (patch: Partial<LevelUpData>) => setData((current) => ({ ...current, ...patch }));
  const setPlan = (plan: LevelUpPlan) => setData((current) => ({ ...current, plan }));

  // The build after each new level, with the picks the plan has so far
  const levels = useMemo<LevelInfo[]>(() => {
    const result: LevelInfo[] = [];
    let before = base;
    let resolvedBefore = resolveBuild(base, content);
    for (let index = 0; index < data.count; index++) {
      const after = applyLevelUp(base, data.plan, index + 1, content);
      if (after.level !== base.level + index + 1) break;
      const resolvedAfter = resolveBuild(after, content);
      result.push({ level: after.level, index, before, after, resolvedBefore, resolvedAfter, changes: changesBetween(resolvedBefore, resolvedAfter, content) });
      before = after;
      resolvedBefore = resolvedAfter;
    }
    return result;
  }, [base, data, content]);

  const final = levels[levels.length - 1]?.after ?? base;
  const finalResolved = levels[levels.length - 1]?.resolvedAfter ?? resolveBuild(base, content);
  const sheetBefore = useMemo(() => deriveFromResolved(resolveBuild(base, content), content), [base, content]);
  const sheetAfter = useMemo(() => deriveFromResolved(finalResolved, content), [finalResolved, content]);
  const rulesOptions = useMemo<RulesOptions>(() => ({ maxLevel: earned, ...(campaign ? { homebrew: campaign.homebrew, multiclass: campaign.multiclass } : {}) }), [earned, campaign]);
  const { points: allowed, unknown: allowedUnknown } = useAllowances();
  const issues = useMemo(() => freePlacesAsHints(withoutAllowed(validateResolved(finalResolved, content, rulesOptions), finalResolved, allowed), finalResolved, content), [finalResolved, content, rulesOptions, allowed]);

  if (available === 0) {
    return (
      <div className="max-w-xl mx-auto my-10 space-y-4">
        <BackLink labels={dictionary.ui} fallback={characterPath(record.publicId)} fallbackName={dictionary.checkpoints.character} />
        <Alert tone="info">{t.unavailable}</Alert>
      </div>
    );
  }

  const name = opened.card.value.name;
  const newSlots = (info: LevelInfo): ChoiceSlot[] => info.changes.slots.map((entry) => entry.slot);
  const openIn = (info: LevelInfo) => {
    // Places among prepared spells may stay free
    const prepared = preparedSpellSlots(info.resolvedAfter, content);
    return newSlots(info).some((slot) => !prepared.has(slot.id) && isSlotOpen(slot, info.resolvedAfter.picks));
  };

  /** Picks of enlarged slots made before the level (with the level's replacement): they stay */
  const keptIn = (info: LevelInfo): Map<string, Set<string>> => {
    const kept = new Map<string, Set<string>>();
    for (const { slot, isNew } of info.changes.slots) {
      if (isNew) continue;
      const picks = new Set(info.resolvedBefore.picks.get(slot.id) ?? []);
      const swap = data.plan.swaps?.find((entry) => entry.level === info.index && entry.slot === slot.id && entry.add);
      if (swap && picks.has(swap.remove) && (info.resolvedAfter.picks.get(slot.id) ?? []).includes(swap.add)) {
        picks.delete(swap.remove);
        picks.add(swap.add);
      }
      kept.set(slot.id, picks);
    }
    return kept;
  };
  const swapSlots = (info: LevelInfo) => levelUpSwapSlots(info.resolvedBefore, info.resolvedAfter, data.plan.classes[info.index]);

  /** Step props for the choice slots of one level: picks go into the plan (before replacements) */
  const slotProps = (info: LevelInfo): StepProps => {
    const draft: CharacterDraft = { build: info.after, notes: '', name, portrait: null, story: {} as CharacterDraft['story'], references: references ?? {} };
    return {
      data: draft,
      update: (patch) => {
        if (!patch.build) return;
        const ids = new Set(info.resolvedAfter.slots.map((slot) => slot.id));
        const choices = Object.fromEntries(Object.entries(data.plan.choices).filter(([id]) => !ids.has(id)));
        for (const [id, shown] of Object.entries(patch.build.choices)) {
          const picks = withoutSwaps(data.plan, id, shown);
          if (ids.has(id) && !sameList(picks, base.choices[id])) choices[id] = picks;
        }
        setPlan({ ...data.plan, choices });
      },
      content,
      resolved: info.resolvedAfter,
      labels,
      t: dictionary.characterWizard,
      dictionary,
    };
  };

  const steps: WizardStep<LevelUpData>[] = [];
  if (available > 1) {
    steps.push({
      key: 'levels',
      label: t.steps.levels,
      render: () => (
        <div className="space-y-6">
          <WizardStepHeader title={t.levelsStep.title} description={formatMessage(t.levelsStep.text, { count: available })} />
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line-subtle bg-surface px-4 py-3">
            <div>
              <span className="block text-sm font-semibold text-fg">{t.levelsStep.label}</span>
              <span className="block text-2xs text-fg-muted">{formatMessage(t.levelsStep.result, { from: base.level, to: base.level + data.count })}</span>
            </div>
            <NumberStepper
              value={data.count}
              min={1}
              max={available}
              onChange={(count) => update({ count, plan: fitPlan(data.plan, count, base) })}
              label={t.levelsStep.label}
              decreaseLabel={t.levelsStep.decrease}
              increaseLabel={t.levelsStep.increase}
            />
          </div>
        </div>
      ),
    });
  }

  for (const info of levels) {
    const stepKey = `level-${info.level}`;
    const children: WizardStep<LevelUpData>[] = [
      {
        key: `${stepKey}-hit-points`,
        label: t.steps.hitPoints,
        validate: (current) => (current.plan.hitPoints[info.index] == null ? t.validation.hitPointsRequired : null),
        render: () => <HitPointsStep info={info} plan={data.plan} onChange={setPlan} content={content} t={t} labels={labels} />,
      },
    ];
    if (info.changes.slots.length > 0) {
      children.push({
        key: `${stepKey}-choices`,
        label: t.steps.choices,
        validate: () => (openIn(info) ? t.validation.choicesOpen : null),
        render: () => (
          <div className="space-y-6">
            <WizardStepHeader title={t.choicesStep.title} description={formatMessage(t.choicesStep.text, { level: info.level })} />
            <ChoiceSlots {...slotProps(info)} slots={newSlots(info)} kept={keptIn(info)} />
          </div>
        ),
      });
    }
    const replaceable = swapSlots(info);
    if (replaceable.length > 0) {
      children.push({
        key: `${stepKey}-swap`,
        label: t.steps.swap,
        validate: (current) => (swapIncomplete(current.plan, info.index) ? t.validation.swapIncomplete : null),
        render: () => (
          <SwapStep
            index={info.index}
            level={info.level}
            slots={replaceable}
            resolved={info.resolvedAfter}
            plan={data.plan}
            onChange={setPlan}
            content={content}
            labels={labels}
            dictionary={dictionary}
          />
        ),
      });
    }
    steps.push({
      key: stepKey,
      label: formatMessage(t.steps.level, { level: info.level }),
      children,
      render: () => (
        <LevelStep
          info={info}
          plan={data.plan}
          onChange={setPlan}
          content={content}
          multiclass={multiclass}
          labels={labels}
          t={t}
          onDetail={setDetail}
          dictionary={dictionary}
        />
      ),
    });
  }

  const differences = sheetDifferences(sheetBefore, sheetAfter, labels, dictionary);
  const blocking = issues.filter((issue) => issue.severity !== 'warning');
  // Replacements that took effect: the replacement is picked in the final build
  const swapped = (data.plan.swaps ?? []).flatMap((swap) => {
    const slot = finalResolved.slots.find((candidate) => candidate.id === swap.slot);
    if (!slot || swap.level >= levels.length || !swap.add || !(finalResolved.picks.get(slot.id) ?? []).includes(swap.add)) return [];
    return [formatMessage(t.summaryStep.swapLine, { add: labels.pick(slot, swap.add, finalResolved), remove: labels.pick(slot, swap.remove, finalResolved) })];
  });
  steps.push({
    key: 'summary',
    label: t.steps.summary,
    hideAside: true,
    validate: () => (isComplete(issues) ? null : t.validation.incomplete),
    render: () => (
      <div className="space-y-6">
        <WizardStepHeader title={t.summaryStep.title} description={t.summaryStep.text} />
        {/* The new level as a moment (plan 20261220 phase 8): a painting above what changes */}
        <Artwork id="event-level-up" sizes="(min-width: 48rem) 36rem, 100vw" className="realm-event-art max-w-xl" brush />
        {blocking.length > 0 && (
          <section className="space-y-2" aria-label={t.summaryStep.issuesTitle}>
            <h3 className="text-sm font-semibold text-fg">{t.summaryStep.issuesTitle}</h3>
            {blocking.map((issue, index) => (
              <Alert key={`${issue.code}|${issue.path}|${index}`} tone="warning">
                {labels.issue(issue)}
              </Alert>
            ))}
          </section>
        )}
        <ValuesTable rows={differences} t={t} title={t.summaryStep.changesTitle} />
        {swapped.length > 0 && (
          <section className="space-y-2" aria-label={t.summaryStep.swapsTitle}>
            <h3 className="text-sm font-semibold text-fg">{t.summaryStep.swapsTitle}</h3>
            <ul className="space-y-1">
              {swapped.map((line) => (
                <li key={line} className="flex items-center gap-2 text-sm text-fg">
                  <Icon name="swap" className="text-fg-faint" />
                  {line}
                </li>
              ))}
            </ul>
          </section>
        )}
        <FeatureList features={levels.flatMap((info) => info.changes.features)} content={content} labels={labels} title={t.summaryStep.featuresTitle} empty={null} onDetail={setDetail} dictionary={dictionary} />
      </div>
    ),
  });

  const submit = async () => {
    setSubmitting(true);
    setNotice(null);
    try {
      const sheet: SectionValues['sheet'] = { ...opened.sheet.value, build: final };
      const collected = collectReferences(final, content, references ?? {});
      if (Object.keys(collected).length > 0) sheet.references = collected;
      else delete sheet.references;
      // The state before the level up stays restorable: without its checkpoint nothing is stored
      await createCheckpoint(record.id, 'level_up');
      const { logId } = await saveSectionWithLog(record.id, 'sheet', sheet, opened.sheet.handle, identity);
      if (campaign && record.campaignId === campaign.id) {
        await reportSheetSave({ campaignId: campaign.id, logId, identity, characterName: name, before: opened.sheet.value, after: sheet, content, labels, dictionary, options: rulesOptions, conform: null, allowed });
      }
      const card: SectionValues['card'] = {
        ...opened.card.value,
        level: final.level,
        classLabel: labels.classes(finalResolved.classes.map((cls) => ({ ref: cls.entry.ref, level: cls.level }))),
      };
      await saveSection(record.id, 'card', card, opened.card.handle, identity);
      // DM roles hear that the character waits for approval; failing only costs the notification
      if (record.campaignId) {
        await apiFetch(`/api/characters/${record.id}/leveled`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).catch((err) =>
          console.error('[characters] Notifying the DM failed:', err),
        );
      }
      saved.current = true;
      window.sessionStorage.removeItem(key);
      queueToast(formatMessage(t.saved, { name, level: final.level }));
      window.location.assign(characterPath(record.publicId));
    } catch (err) {
      console.error('[characters] Saving the level up failed:', err);
      setNotice({ tone: 'danger', message: err instanceof CharacterApiError && err.status !== 500 ? err.message : t.saveFailed });
      setSubmitting(false);
    }
  };

  const aside = (
    <div className="space-y-4">
      <div>
        <span className="block font-serif font-bold text-heading truncate">{name}</span>
        <span className="block text-2xs text-fg-muted">
          {[labels.classes(finalResolved.classes.map((cls) => ({ ref: cls.entry.ref, level: cls.level }))), formatMessage(dictionary.characterWizard.preview.level, { level: final.level })]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </div>
      <AbilityGrid sheet={sheetAfter} labels={labels} />
      <CombatStats sheet={sheetAfter} labels={labels} dictionary={dictionary} />
    </div>
  );

  return (
    <RollStreamProvider campaignId={record.campaignId} identity={identity} characterName={name} labels={dictionary.rollStream}>
      <Wizard
        title={t.title}
        subtitle={formatMessage(t.subtitle, { name, from: base.level, to: final.level })}
        steps={steps}
        data={data}
        onUpdate={update}
        labels={dictionary.wizard}
        submitLabel={t.submit}
        submittingLabel={t.submitting}
        isSubmitting={submitting}
        onSubmit={() => void submit()}
        cancelHref={characterPath(record.publicId)}
        isDirty={false}
        notice={notice}
        contentTop={allowedUnknown && issues.some(({ severity }) => severity === 'error') ? <Alert tone="warning" className="mb-4">{dictionary.characters.fixes.allowedUnknown}</Alert> : null}
        aside={aside}
      />
      {detail && (
        <DetailDrawer open title={featureName(detail, content, labels)} onClose={() => setDetail(null)} closeLabel={dictionary.ui.close}>
          <div className="space-y-4">
            <RulesText text={featureDescription(detail, content, labels)} />
            <EntryNotice dictionary={dictionary} entry={{ ref: content.resolve(detail.source, detail.ref) ?? detail.ref, modified: content.get(detail.source, detail.ref)?.modified, ai: content.get(detail.source, detail.ref)?.ai }} />
          </div>
        </DetailDrawer>
      )}
    </RollStreamProvider>
  );
}

type LevelUpLabels = TranslationDictionary['levelUp'];

/** Class choice (with multiclassing), new features and changed values of one level */
function LevelStep({
  info,
  plan,
  onChange,
  content,
  multiclass,
  labels,
  t,
  onDetail,
  dictionary,
}: {
  info: LevelInfo;
  plan: LevelUpPlan;
  onChange: (plan: LevelUpPlan) => void;
  content: RulesContent;
  multiclass: boolean;
  dictionary: TranslationDictionary;
  labels: RulesLabels;
  t: LevelUpLabels;
  onDetail: (feature: DerivedFeature) => void;
}) {
  const choices = levelUpClassChoices(info.before, content, multiclass);
  const current = plan.classes[info.index];
  const levelsOf = (ref: string) => info.resolvedBefore.classes.find((cls) => refKey(cls.ref) === refKey(ref))?.level ?? 0;
  const select = (ref: string) => {
    if (ref === current) return;
    // Later levels and the hit points of this level depend on the class
    const hitPoints = plan.hitPoints.map((value, index) => (index === info.index ? null : value));
    const swaps = plan.swaps?.filter((swap) => swap.level !== info.index);
    onChange({ ...plan, classes: plan.classes.map((value, index) => (index === info.index ? ref : value)), hitPoints, ...(swaps ? { swaps } : {}) });
  };
  return (
    <div className="space-y-6">
      <WizardStepHeader title={formatMessage(t.levelStep.title, { level: info.level })} description={t.levelStep.text} />
      {choices.length > 1 && (
        <section className="space-y-3" aria-label={t.levelStep.classTitle}>
          <div>
            <h3 className="text-sm font-semibold text-fg">{t.levelStep.classTitle}</h3>
            <p className="text-xs text-fg-muted">{t.levelStep.classText}</p>
          </div>
          <div role="radiogroup" aria-label={t.levelStep.classTitle} className="realm-option-grid">
            {choices.map((ref) => {
              const entry = content.get('class', ref);
              if (!entry) return null;
              const levels = levelsOf(ref);
              return (
                <OptionCard
                  key={ref}
                  title={labels.text(entry.name)}
                  origin={labels.origin(ref)}
                  checked={refKey(current) === refKey(ref)}
                  onSelect={() => select(ref)}
                  badge={levels === 0 ? t.levelStep.newClass : undefined}
                  description={formatMessage(t.levelStep.classLevel, { level: levels + 1 })}
                />
              );
            })}
          </div>
        </section>
      )}
      <FeatureList features={info.changes.features} content={content} labels={labels} title={t.levelStep.featuresTitle} empty={t.levelStep.noFeatures} onDetail={onDetail} dictionary={dictionary} />
      <ValuesTable rows={info.changes.values.flatMap((value) => valueRow(value, info, labels, t))} t={t} title={t.levelStep.valuesTitle} />
    </div>
  );
}

function valueRow(value: LevelUpValue, info: LevelInfo, labels: RulesLabels, t: LevelUpLabels) {
  const none = t.levelStep.none;
  switch (value.kind) {
    case 'max-hp':
    case 'hit-dice':
      return [{ label: t.levelStep.values[value.kind], before: String(value.before), after: String(value.after) }];
    case 'proficiency-bonus':
      return [{ label: t.levelStep.values[value.kind], before: labels.modifier(value.before), after: labels.modifier(value.after) }];
    case 'spell-slots':
      return [{ label: t.levelStep.values['spell-slots'], before: value.before.join(' / ') || none, after: value.after.join(' / ') || none }];
    case 'pact-slots': {
      const text = (slots: { count: number; level: number } | null) => (slots ? formatMessage(t.levelStep.pactValue, slots) : none);
      return [{ label: t.levelStep.values['pact-slots'], before: text(value.before), after: text(value.after) }];
    }
    case 'counter': {
      const counter = info.resolvedAfter.classes.flatMap((cls) => cls.entry.data.counters ?? []).find((entry) => entry.key === value.key);
      if (!counter) return [];
      return [{ label: labels.text(counter.name), before: value.before === null ? none : String(value.before), after: String(value.after) }];
    }
  }
}

function ValuesTable({ rows, t, title }: { rows: { label: string; before: string; after: string }[]; t: LevelUpLabels; title: string }) {
  if (rows.length === 0) return null;
  return (
    <section className="space-y-2" aria-label={title}>
      <h3 className="text-sm font-semibold text-fg">{title}</h3>
      <table className="w-full text-xs">
        <thead>
          <tr className="text-left text-fg-muted">
            <th className="font-medium py-1">{t.levelStep.value}</th>
            <th className="font-medium py-1">{t.levelStep.before}</th>
            <th className="font-medium py-1">{t.levelStep.after}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label} className="border-t border-line-subtle">
              <td className="py-1.5 pr-2 text-fg-secondary">{row.label}</td>
              <td className="py-1.5 pr-2 text-fg-muted">{row.before}</td>
              <td className="py-1.5 font-semibold text-fg">{row.after}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function FeatureList({
  features,
  content,
  labels,
  title,
  empty,
  onDetail,
  dictionary,
}: {
  features: DerivedFeature[];
  content: RulesContent;
  labels: RulesLabels;
  title: string;
  empty: string | null;
  onDetail: (feature: DerivedFeature) => void;
  dictionary: TranslationDictionary;
}) {
  if (features.length === 0 && empty === null) return null;
  return (
    <section className="space-y-2" aria-label={title}>
      <h3 className="text-sm font-semibold text-fg">{title}</h3>
      {features.length === 0 ? (
        <p className="text-xs text-fg-muted">{empty}</p>
      ) : (
        <ul className="space-y-2">
          {features.map((feature) => (
            <li key={`${feature.source}|${feature.ref}|${feature.key}|${feature.level}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line-subtle bg-surface px-3 py-2">
              <span className="text-sm text-fg">{featureName(feature, content, labels)}</span>
              {featureDescription(feature, content, labels) && (
                <button type="button" className="realm-details-link" onClick={() => onDetail(feature)}>
                  <Icon name="info" />
                  {dictionary.ui.details}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Fixed value or a roll of the level's hit die; a roll counts once made */
function HitPointsStep({
  info,
  plan,
  onChange,
  content,
  t,
  labels,
}: {
  info: LevelInfo;
  plan: LevelUpPlan;
  onChange: (plan: LevelUpPlan) => void;
  content: RulesContent;
  t: LevelUpLabels;
  labels: RulesLabels;
}) {
  const s = t.hitPointsStep;
  const dice = laterLevelDice(info.resolvedAfter);
  const die = dice[info.level - 2] ?? 0;
  const sheet = useMemo(() => deriveFromResolved(info.resolvedAfter, content), [info, content]);
  const modifier = sheet.abilities.con.modifier;
  const value = plan.hitPoints[info.index] ?? null;
  const set = (next: LevelUpPlan['hitPoints'][number]) => onChange({ ...plan, hitPoints: plan.hitPoints.map((entry, index) => (index === info.index ? next : entry)) });
  const rolled = typeof value === 'number';
  const stream = useRollStream();
  const roll = () => {
    const result = rollDie(die);
    set(result);
    stream?.({ occasion: { kind: 'hit-points', level: info.level }, formula: `1d${die}`, dice: [result] });
  };
  const gain = value === null ? null : levelHitPoints(die, value, modifier);
  return (
    <div className="space-y-6">
      <WizardStepHeader title={s.title} description={formatMessage(s.text, { die, modifier: labels.modifier(modifier) })} />
      <SegmentedControl<'fixed' | 'roll' | null>
        label={s.title}
        value={value === null ? null : rolled ? 'roll' : 'fixed'}
        onChange={(choice) => {
          if (rolled) return;
          if (choice === 'fixed') set('fixed');
          else roll();
        }}
        options={[
          { value: 'fixed', label: `${s.fixed}: ${averageHitDie(die)}` },
          { value: 'roll', label: formatMessage(s.rollButton, { die }) },
        ]}
      />
      {value === null && <p className="text-xs text-fg-muted">{s.choose}</p>}
      {rolled && (
        <p className="flex items-center gap-2 text-sm text-fg">
          <Icon name="dices" />
          {formatMessage(s.rolled, { value })}
          <span className="text-2xs text-fg-muted">{s.locked}</span>
        </p>
      )}
      {gain !== null && <p className="text-sm font-semibold text-fg">{formatMessage(s.gain, { value: gain, max: sheet.hitPoints.max })}</p>}
    </div>
  );
}

/** Opens card and sheet, then the editor */
function Loader({ record, identity, ...rest }: Omit<Parameters<typeof Editor>[0], 'opened' | 'standing'>) {
  const [opened, setOpened] = useState<Opened | null | 'failed'>(null);
  const campaign = rest.campaign;
  const rules = useMemo(
    () => ({ advancement: campaign?.advancement ?? ('free' as const), playerAdvancement: campaign?.playerAdvancement ?? ('none' as const) }),
    [campaign],
  );
  const level = opened && opened !== 'failed' ? opened.sheet.value.build.level : null;
  const advancement = useAdvancement({ campaignId: campaign?.id ?? null, characterId: record.id, ownerId: identity.userId, identity, rules, level });
  const standing = advancement.value?.standing ?? null;
  const standingLoading = rules.advancement !== 'free' && !standing && !advancement.failed;
  useEffect(() => {
    void Promise.all([
      openOwnSection(record.id, 'card', record.sections.card, identity),
      openOwnSection(record.id, 'sheet', record.sections.sheet, identity),
    ]).then(([card, sheet]) =>
      setOpened(card.ok && sheet.ok ? { card: { value: card.value, handle: card.handle }, sheet: { value: sheet.value, handle: sheet.handle } } : 'failed'),
    );
  }, [record, identity]);
  if (opened === 'failed' || (advancement.failed && !standing)) {
    return (
      <div className="max-w-xl mx-auto my-10">
        {opened === 'failed' ? <Alert tone="danger">{rest.dictionary.levelUp.loadFailed}</Alert> : <LoadFailed text={rest.dictionary.levelUp.standingFailed} onRetry={advancement.again} dictionary={rest.dictionary} />}
      </div>
    );
  }
  if (!opened || standingLoading) {
    return (
      <p className="flex items-center justify-center py-16 text-fg-muted">
        <Icon name="loader" className="animate-spin text-accent" />
      </p>
    );
  }
  return <Editor {...rest} record={record} identity={identity} opened={opened} standing={standing} />;
}

function LevelUpWizard({ lang, userId, sources, record, campaign }: LevelUpWizardProps) {
  // Whatever the new levels offer ([SEC-1])
  useOptionPictures();
  const dictionary = getTranslations(lang);
  return (
    <IdentityGate userId={userId} labels={dictionary.identity}>
      {(identity) => (
        <EditGate record={record} identity={identity} lang={lang} hold={EditHold}>
          <CampaignRulesGate sources={sources} campaignId={record.campaignId} characterId={record.id} identity={identity} dictionary={dictionary}>
            {(content) => <Loader record={record} identity={identity} content={content} dictionary={dictionary} lang={lang} campaign={campaign} />}
          </CampaignRulesGate>
        </EditGate>
      )}
    </IdentityGate>
  );
}

export default withRules(LevelUpWizard);
