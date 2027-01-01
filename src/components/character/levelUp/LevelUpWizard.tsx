/**
 * Level-up wizard (/characters/<public_id>/level-up, plan
 * 20261206_plan_level_up.md, section 5; redesign, step 17): at most five steps,
 * however many levels are gained: the classes that gain them (with
 * multiclassing) and what they bring, hit points (fixed value or a roll), the
 * choices they open, what may be replaced, and the summary. It saves the
 * build as a new revision of the sheet and updates the card.
 *
 * The decisions live in a `LevelUpPlan`; the build is always derived from
 * the stored build plus the plan (`applyLevelUp`), so going back and
 * changing the class of an earlier level never leaves stale picks behind.
 * The plan is kept in sessionStorage until the level up is saved.
 */
import { withRules } from '../../base/withRules';
import { apiFetch } from '../../../lib/api/request';
import { useEffect, useMemo, useRef, useState, type ComponentProps } from 'react';
import Alert from '../../base/Alert';
import BackLink from '../../base/BackLink';
import Icon from '../../base/Icon';
import { later } from '../../base/Later';
import Wizard, { type WizardNotice } from '../../base/wizard/Wizard';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import { wizardSearch } from '../../base/wizard/WizardSearch';
import type { WizardStep } from '../../base/wizard/types';
import IdentityGate from '../../identity/IdentityGate';
import PortraitImage from '../PortraitImage';
import CampaignRulesGate from '../CampaignRulesGate';
import EditGate from '../EditGate';
import EditHold from '../EditHold';
import { LoadFailed } from '../SheetClosed';
import { useAllowances } from '../useAllowances';
import { withoutAllowed } from '../../../lib/characters/allowances';
import ChoiceSlots from '../wizard/ChoiceSlots';
import { ChoiceHead } from '../wizard/choice';
import { useOptionPictures } from '../wizard/optionPictures';
import { isSlotOpen } from '../../../lib/characters/wizardChecklist';
import { RollStreamProvider } from '../../play/RollStream';
import type { CharacterDraft, StepProps } from '../wizard/types';
import { createRulesLabels } from '../labels';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/advancing';
import '../../../i18n/parts/base';
import '../../../i18n/parts/rollStream';
import '../../../i18n/parts/checkpoints';
import '../../../i18n/parts/characterWizard';
import '../../../i18n/parts/identity';
import type { TranslationDictionary } from '../../../i18n/en';
import type { Identity } from '../../../lib/crypto/identity';
import type { CharacterRecord } from '../../../lib/characters/wire';
import { CharacterApiError, openOwnSection, type SectionHandle, type SectionValues } from '../../../lib/characters/client';
import { reportSheetSave } from '../logReport';
import { characterPath } from '../../../lib/characters/paths';
import { appliedSwaps, changesBetween, earnedLevel, levelUpHitPointsDone, netSwaps, withoutSwaps, type Advancement, type LevelUpPlan } from '../../../lib/rules/srd521/advancement';
import { resolveBuild } from '../../../lib/rules/srd521/choices';
import { withCurrentRefs, type ContentSource, type RulesContent } from '../../../lib/rules/srd521/content';
import { collectReferences } from '../../../lib/rules/srd521/references';
import { freePlacesAsHints, slotOfPath } from '../../../lib/rules/srd521/problems';
import { preparedSpellSlots } from '../../../lib/rules/srd521/restChoices';
import { buildAtTable, type TableChoices } from '../../../lib/rules/srd521/tableBuild';
import { isComplete, MAX_LEVEL, validateResolved, type RulesOptions } from '../../../lib/rules/srd521/validate';
import { formatMessage } from '../../../lib/ui/format';
import { queueToast } from '../../../lib/ui/toast';
import type { PlayerAdvancement } from '../../../lib/campaign/rules';
import { useAdvancement } from '../../play/useAdvancement';
import { GainRows, ValueRows } from './GainList';
import { newGains, valueChanges } from './gains';
import HitPointsStep from './HitPointsStep';
import LevelStep from './LevelStep';
import { fitPlan, levelsOf, loadStoredData, storageKey, swapIncomplete, swapSlotsOf, type LevelUpData } from './plan';
import { levelUpSaving } from './saving';
import SwapStep from './SwapStep';
import { strokesOf } from './strokes';
import type LevelUpDoneView from './LevelUpDone';
import type { CharacterStanding } from '../../../lib/campaign/advancements';
import '../../../styles/level-up.css';

const StandingWaits = later(() => import('../../play/StandingWaits'));
/** The celebration once everything is saved; without it a toast on the sheet says so */
const LevelUpDone = later<ComponentProps<typeof LevelUpDoneView> & { onFailed: () => void }>(() => import('./LevelUpDone'), { failed: (props) => props.onFailed() });

/** As many values stand beside the steps; the summary has them all */
const ASIDE_MAX = 8;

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

interface Opened {
  card: { value: SectionValues['card']; handle: SectionHandle };
  sheet: { value: SectionValues['sheet']; handle: SectionHandle };
  /** Choices made at the table after a rest: the level up starts from them */
  table: TableChoices;
}

const sameList = (a: readonly string[] | undefined, b: readonly string[] | undefined) => JSON.stringify(a ?? []) === JSON.stringify(b ?? []);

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
  const base = useMemo(() => buildAtTable(withCurrentRefs(opened.sheet.value.build, content), opened.table, content, opened.sheet.handle.revision), [opened, content]);
  const references = opened.sheet.value.references;
  const labels = useMemo(() => createRulesLabels(dictionary, lang, content, references), [dictionary, lang, content, references]);
  // XP and granted levels from the campaign's ledger (none outside a campaign: free)
  const earned = earnedLevel({ advancement: campaign?.advancement ?? 'free', xp: standing?.xp, grantedLevel: standing?.level ?? null, floor: base.level });
  const available = Math.max(0, Math.min(MAX_LEVEL, earned) - base.level);
  const multiclass = campaign ? campaign.multiclass : true;
  const key = storageKey(record, opened.sheet.handle.revision, opened.table.restChoices);

  const [data, setData] = useState<LevelUpData>(() => {
    const stored = loadStoredData(key);
    const count = Math.min(Math.max(stored?.count ?? 1, 1), Math.max(available, 1));
    return { count, plan: fitPlan(stored?.plan ?? { classes: [], hitPoints: [], choices: {} }, count, base) };
  });
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<WizardNotice | null>(null);
  /** Saved: the celebration stands over the wizard */
  const [done, setDone] = useState(false);
  const saved = useRef(false);
  // Remembers what is stored, for a second try
  const [save] = useState(() => levelUpSaving(record.id, opened, identity));

  useEffect(() => {
    if (!saved.current) window.sessionStorage.setItem(key, JSON.stringify(data));
  }, [key, data]);

  const update = (patch: Partial<LevelUpData>) => setData((current) => ({ ...current, ...patch }));
  const setPlan = (plan: LevelUpPlan) => setData((current) => ({ ...current, plan }));

  const levels = useMemo(() => levelsOf(base, data, content), [base, data, content]);
  const applied = useMemo(() => appliedSwaps(base, data.plan, levels.length, content), [base, data.plan, levels.length, content]);
  const resolvedBase = useMemo(() => resolveBuild(base, content), [base, content]);
  const last = levels.at(-1);
  const final = last?.after ?? base;
  const finalResolved = last?.resolvedAfter ?? resolvedBase;
  const texts = useMemo(() => ({ content, labels, dictionary }), [content, labels, dictionary]);
  // In a campaign the character may carry other weapons by now than it started with
  const values = useMemo(() => valueChanges(resolvedBase, finalResolved, texts, !record.campaignId), [resolvedBase, finalResolved, texts, record.campaignId]);
  const rulesOptions = useMemo<RulesOptions>(() => ({ maxLevel: earned, ...(campaign ? { homebrew: campaign.homebrew, multiclass: campaign.multiclass } : {}) }), [earned, campaign]);
  const { points: allowed, unknown: allowedUnknown } = useAllowances();
  const issues = useMemo(() => freePlacesAsHints(withoutAllowed(validateResolved(finalResolved, content, rulesOptions), finalResolved, allowed), finalResolved, content), [finalResolved, content, rulesOptions, allowed]);

  /** While the Hit Die rolls, the values beside it stay as they were before it */
  const [rolling, setRolling] = useState(false);
  const shownValues = useRef(values);
  if (!rolling) shownValues.current = values;

  const pictured = useOptionPictures();

  if (available === 0) {
    return (
      <div className="max-w-xl mx-auto my-10 space-y-4">
        <BackLink labels={dictionary.ui} fallback={characterPath(record.publicId)} fallbackName={dictionary.checkpoints.character} />
        <Alert tone="info">{t.unavailable}</Alert>
      </div>
    );
  }

  const { name, portrait, art } = opened.card.value;
  /** What the new levels ask for, all at once: the picks stand in the last build */
  const slots = changesBetween(resolvedBase, finalResolved, content).slots;
  // Places among prepared spells may stay free
  const prepared = preparedSpellSlots(finalResolved, content);
  const open = slots.filter(({ slot }) => !prepared.has(slot.id) && isSlotOpen(slot, finalResolved.picks)).length;
  // Replacements that took effect: the replacement is picked in the final build
  const swaps = netSwaps(applied, finalResolved).flatMap((swap) => {
    const slot = finalResolved.slots.find((candidate) => candidate.id === swap.slot);
    return slot ? [{ ...swap, slot }] : [];
  });
  const gains = newGains(resolvedBase, finalResolved, texts, new Set(swaps.map(({ add }) => add)));

  /** Picks of enlarged slots made before the level up, with what replaces them: they stay */
  const kept = new Map<string, Set<string>>();
  for (const { slot, isNew } of slots) {
    if (isNew) continue;
    const picks = new Set(resolvedBase.picks.get(slot.id) ?? []);
    for (const swap of swaps) if (swap.slot.id === slot.id && picks.delete(swap.remove)) picks.add(swap.add);
    kept.set(slot.id, picks);
  }

  /** Step props of the choice slots: picks go into the plan (before replacements) */
  const draft: CharacterDraft = { build: final, notes: '', name, portrait: portrait ?? null, story: {} as CharacterDraft['story'], references: references ?? {} };
  const slotProps: StepProps = {
    data: draft,
    update: (patch) => {
      if (!patch.build) return;
      const ids = new Set(finalResolved.slots.map((slot) => slot.id));
      const choices = Object.fromEntries(Object.entries(data.plan.choices).filter(([id]) => !ids.has(id)));
      for (const [id, shown] of Object.entries(patch.build.choices)) {
        const picks = withoutSwaps(applied, id, shown);
        if (ids.has(id) && !sameList(picks, base.choices[id])) choices[id] = picks;
      }
      setPlan({ ...data.plan, choices });
    },
    content,
    resolved: finalResolved,
    labels,
    t: dictionary.characterWizard,
    dictionary,
  };

  const steps: WizardStep<LevelUpData>[] = [
    {
      key: 'level',
      label: data.count > 1 ? t.steps.levels : formatMessage(t.steps.level, { level: final.level }),
      noSearch: true,
      render: () => (
        <LevelStep
          name={name}
          levels={levels}
          available={available}
          onCount={(count) => update({ count, plan: fitPlan(data.plan, count, base) })}
          plan={data.plan}
          onChange={setPlan}
          multiclass={multiclass}
          inCampaign={campaign !== null}
          problems={issues.filter(({ code }) => code.startsWith('multiclass.')).map((issue) => labels.issue(issue))}
          values={values}
          features={gains.filter(({ feature }) => feature)}
          content={content}
          labels={labels}
          dictionary={dictionary}
          pictured={pictured}
        />
      ),
    },
    {
      key: 'hit-points',
      label: t.steps.hitPoints,
      noSearch: true,
      validate: ({ plan, count }) => (levelUpHitPointsDone(plan, count) ? null : t.validation.hitPointsRequired),
      render: () => <HitPointsStep levels={levels} plan={data.plan} onChange={setPlan} onRolling={setRolling} content={content} t={t.hitPointsStep} labels={labels} />,
    },
  ];
  if (slots.length > 0) {
    steps.push({
      key: 'choices',
      label: t.steps.choices,
      validate: () => (open > 0 ? t.validation.choicesOpen : null),
      render: () => (
        <>
          <WizardStepHeader title={t.choicesStep.title} description={t.choicesStep.text} />
          <ChoiceSlots {...slotProps} slots={slots.map(({ slot }) => slot)} kept={kept} />
        </>
      ),
    });
  }
  if (levels.some((info) => swapSlotsOf(info, data.plan).length > 0)) {
    steps.push({
      key: 'swap',
      label: t.steps.swap,
      noSearch: true,
      validate: ({ plan }) => (swapIncomplete(levels, plan) ? t.validation.swapIncomplete : null),
      render: () => <SwapStep levels={levels} plan={data.plan} onChange={setPlan} content={content} labels={labels} dictionary={dictionary} />,
    });
  }

  const blocking = issues.filter((issue) => issue.severity !== 'warning');
  /** What is open or wrong, with the choice it is about */
  const issueText = (issue: (typeof issues)[number]) => {
    const slot = slotOfPath(finalResolved.slots, issue.path ?? '');
    if (!slot) return labels.issue(issue);
    const { title } = labels.slotParts(slot);
    return issue.severity === 'incomplete' ? formatMessage(t.summaryStep.issueOpen, { title }) : formatMessage(t.summaryStep.issueOf, { title, text: labels.issue(issue) });
  };
  steps.push({
    key: 'summary',
    label: t.steps.summary,
    noSearch: true,
    validate: () => (isComplete(issues) ? null : t.validation.incomplete),
    render: () => (
      <div className="realm-level-step">
        <WizardStepHeader title={formatMessage(t.summaryStep.title, { name, level: final.level })} description={record.campaignId ? t.summaryStep.textCampaign : t.summaryStep.text} />
        {blocking.length > 0 && (
          <section className="space-y-2" aria-label={t.summaryStep.issuesTitle}>
            <ChoiceHead title={t.summaryStep.issuesTitle} />
            {blocking.map((issue, index) => (
              <Alert key={`${issue.code}|${issue.path}|${index}`} tone="warning">
                {issueText(issue)}
              </Alert>
            ))}
          </section>
        )}
        <section className="space-y-3" aria-label={t.summaryStep.changesTitle}>
          <ChoiceHead title={t.summaryStep.changesTitle} />
          <ValueRows rows={values} t={t} />
        </section>
        {gains.length > 0 && (
          <section className="space-y-3" aria-label={t.summaryStep.newTitle}>
            <ChoiceHead title={t.summaryStep.newTitle} />
            <GainRows gains={gains} content={content} labels={labels} dictionary={dictionary} pictured={pictured} />
          </section>
        )}
        {swaps.length > 0 && (
          <section className="space-y-3" aria-label={t.summaryStep.swapsTitle}>
            <ChoiceHead title={t.summaryStep.swapsTitle} />
            <ul className="realm-surface realm-list-rule realm-level-gains">
              {swaps.map(({ slot, add, remove }) => (
                <li key={`${slot.id}|${add}`}>
                  <span className="realm-level-gains__row">
                    <Icon name="swap" className="text-fg-secondary" />
                    {formatMessage(t.summaryStep.swapLine, { add: labels.pick(slot, add, finalResolved), remove: labels.pick(slot, remove, finalResolved) })}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    ),
  });

  const toSheet = () => window.location.assign(characterPath(record.publicId));

  const submit = async () => {
    setSubmitting(true);
    setNotice(null);
    LevelUpDone.preload();
    try {
      const sheet: SectionValues['sheet'] = { ...opened.sheet.value, build: final };
      const collected = collectReferences(final, content, references ?? {});
      if (Object.keys(collected).length > 0) sheet.references = collected;
      else delete sheet.references;
      const card: SectionValues['card'] = {
        ...opened.card.value,
        level: final.level,
        classLabel: labels.classes(finalResolved.classes.map((cls) => ({ ref: cls.entry.ref, level: cls.level }))),
      };
      await save({ sheet, card }, async ({ logId, before, after }) => {
        if (campaign && record.campaignId === campaign.id) {
          await reportSheetSave({ campaignId: campaign.id, logId, identity, characterName: name, before, after, content, labels, dictionary, options: rulesOptions, conform: null, allowed });
        }
      });
      // DM roles hear that the character waits for approval; failing only costs the notification
      if (record.campaignId) {
        await apiFetch(`/api/characters/${record.id}/leveled`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).catch((err) =>
          console.error('[characters] Notifying the DM failed:', err),
        );
      }
      saved.current = true;
      window.sessionStorage.removeItem(key);
      setDone(true);
    } catch (err) {
      console.error('[characters] Saving the level up failed:', err);
      setNotice({ tone: 'danger', message: err instanceof CharacterApiError && err.status !== 500 ? err.message : t.saveFailed });
      setSubmitting(false);
    }
  };

  const classes = labels.classes(finalResolved.classes.map((cls) => ({ ref: cls.entry.ref, level: cls.level })));
  const picture = (beside = '') => <PortraitImage portrait={portrait ?? null} art={art} alt="" className={`realm-art realm-level-face${beside}`} />;
  const aside = (plain: boolean) => (
    <div className="space-y-4">
      <div className="realm-sofar__picture" aria-hidden="true">
        {picture(' realm-level-face--beside')}
      </div>
      <div>
        <p className="font-serif text-2xl leading-tight font-medium break-words text-heading">{name}</p>
        <p className="text-sm text-fg-secondary">{formatMessage(t.becomes, { from: base.level, to: final.level })}</p>
      </div>
      {!plain && <ValueRows rows={shownValues.current.slice(0, ASIDE_MAX)} t={t} />}
      {!plain && shownValues.current.length > ASIDE_MAX && <p className="text-xs text-fg-secondary">{formatMessage(t.levelStep.more, { count: shownValues.current.length - ASIDE_MAX })}</p>}
    </div>
  );

  return (
    <RollStreamProvider campaignId={record.campaignId} identity={identity} characterName={name} labels={dictionary.rollStream}>
      <Wizard
        title={t.title}
        status={t.status}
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
        search={wizardSearch(dictionary.characterWizard.search)}
        contentTop={allowedUnknown && issues.some(({ severity }) => severity === 'error') ? <Alert tone="warning" className="mb-4">{dictionary.characters.fixes.allowedUnknown}</Alert> : null}
        // The first step and the summary show the same values themselves
        aside={(step) => aside(step === 'level' || step === 'summary')}
        asidePlain
        headPicture={picture()}
      />
      {done && (
        <LevelUpDone
          name={name}
          portrait={portrait ?? null}
          art={art}
          strokes={strokesOf(final)}
          line={[labels.text(finalResolved.species?.name), classes].filter(Boolean).join(', ')}
          from={base.level}
          to={final.level}
          values={values}
          gains={gains}
          content={content}
          pictured={pictured}
          lang={lang}
          onClose={toSheet}
          onFailed={() => {
            queueToast(formatMessage(t.saved, { name, level: final.level }));
            toSheet();
          }}
        />
      )}
    </RollStreamProvider>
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
  const waits = advancement.value?.waits ?? null;
  const standingLoading = rules.advancement !== 'free' && !advancement.value && !advancement.failed;
  useEffect(() => {
    void Promise.all([
      openOwnSection(record.id, 'card', record.sections.card, identity),
      openOwnSection(record.id, 'sheet', record.sections.sheet, identity),
      openOwnSection(record.id, 'state', record.sections.state, identity),
    ]).then(([card, sheet, state]) =>
      // Without a readable play state the sheet's own choices count, as they do at the table then
      setOpened(card.ok && sheet.ok ? { card: { value: card.value, handle: card.handle }, sheet: { value: sheet.value, handle: sheet.handle }, table: state.ok ? { restChoices: state.value.restChoices, restBase: state.value.restBase } : {} } : 'failed'),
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
  // What was chosen so far stays in the tab until somebody confirmed the ledger
  if (waits) {
    return (
      <div className="max-w-xl mx-auto my-10 space-y-4">
        <StandingWaits why={waits} />
        <BackLink labels={rest.dictionary.ui} fallback={characterPath(record.publicId)} fallbackName={rest.dictionary.checkpoints.character} />
      </div>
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
