/**
 * Item conditions of a campaign in its settings (phase L1): DM roles switch
 * the house rule on, choose the standard stages or own stages (two to ten,
 * best first), the weapon penalty and the wear mode. Saved as encrypted
 * campaign content of kind `item_conditions`.
 */
import { useEffect, useState } from 'react';
import Alert from '../../base/Alert';
import Artwork from '../../base/Artwork';
import Button from '../../base/Button';
import NumberStepper from '../../base/NumberStepper';
import SegmentedControl from '../../base/SegmentedControl';
import Tag from '../../base/Tag';
import Toggle from '../../base/Toggle';
import IdentityGate from '../../identity/IdentityGate';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/base';
import '../../../i18n/parts/campaignWizard';
import '../../../i18n/parts/identity';
import '../../../i18n/parts/items';
import '../../../i18n/parts/vocabulary';
import type { TranslationDictionary } from '../../../i18n/en';
import type { Identity } from '../../../lib/crypto/identity';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import { ContentRequestError } from '../../../lib/campaignContent/client';
import {
  CONDITION_LIMITS,
  CONDITION_MODES,
  REPAIR_RESTS,
  STANDARD_QUALITY,
  STANDARD_STAGES,
  WEAR_MODES,
  activeStages,
  defaultStage,
  parseConditionSettings,
  repairRules,
  stageName,
  type ConditionSettings,
  type ConditionStage,
  type RepairRules,
  type TierBonus,
} from '../../../lib/items/conditions';
import { addMaterialPack } from '../../../lib/items/materialStore';
import { materialTexts } from '../../../lib/items/materialTexts';
import { loadConditionSettings, saveConditionSettings, type OpenConditionSettings } from '../../../lib/items/conditionStore';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import OpenRow from '../settings/OpenRow';
import { SettingsActions, SubView, useSettingsFrame, useSettingsUnit } from '../settings/frame';
import ChoiceList from '../wizard/ChoiceList';
import Folds, { type Fold } from '../wizard/Folds';
import SetupRow from '../wizard/SetupRow';
import StageView from './StageView';
import '../../../styles/campaign-setup.css';

type Labels = TranslationDictionary['itemConditions'];

interface ConditionEditorProps {
  campaignId: string;
  userId: string;
  lang: Locale;
}

const newStageId = () => `stage-${crypto.randomUUID().slice(0, 8)}`;

const highest = (table: TierBonus | undefined): number => Math.max(0, ...Object.values(table ?? {}));

/** What a stage does, in one line */
function stageLine(stage: ConditionStage, isStart: boolean, t: Labels): string {
  const damage = highest(stage.bonus?.damage);
  const armor = highest(stage.bonus?.armor);
  return [
    formatMessage(t.stageLine.value, { percent: stage.value }),
    ...(stage.unusable ? [t.stageLine.unusable] : stage.armor > 0 || stage.weapon > 0 ? [formatMessage(t.stageLine.loss, { armor: stage.armor, weapon: stage.weapon })] : []),
    ...(!stage.unusable && (damage > 0 || armor > 0) ? [formatMessage(t.bonusSummary, { damage, armor })] : []),
    ...(isStart ? [t.stageLine.start] : []),
  ].join(', ');
}

function repairSummary(repair: RepairRules, t: Labels): string {
  const ways = [...(repair.tools ? [t.repairTools] : []), ...(repair.spells ? [t.repairSpells] : [])].join(', ');
  if (!ways) return t.summaries.repairNone;
  return formatMessage(repair.rest === 'free' ? t.summaries.repairFree : repair.rest === 'short' ? t.summaries.repairShort : t.summaries.repairLong, { ways });
}

/** Trims names; standard ids may stay unnamed, own stages need a name */
export function normalizeConditions(draft: ConditionSettings): ConditionSettings | null {
  const stages = draft.stages.map((stage) => {
    const name = stage.name?.trim();
    const { name: _drop, ...rest } = stage;
    return name ? { ...rest, name } : rest;
  });
  return parseConditionSettings({ ...draft, stages });
}

export default function ConditionEditor({ campaignId, userId, lang }: ConditionEditorProps) {
  const dictionary = getTranslations(lang);
  return (
    <IdentityGate userId={userId} labels={dictionary.identity} compact>
      {(identity) => <Editor campaignId={campaignId} identity={identity} dictionary={dictionary} />}
    </IdentityGate>
  );
}

function Editor({ campaignId, identity, dictionary }: { campaignId: string; identity: Identity; dictionary: TranslationDictionary }) {
  const t = dictionary.itemConditions;
  const actions = dictionary.campaignWizard.actions;
  const { wide } = useSettingsFrame();
  const [opened, setOpened] = useState<OpenConditionSettings | null>(null);
  const [draft, setDraft] = useState<ConditionSettings | null>(null);
  // The stage that is open; `before` is what Cancel puts back
  const [view, setView] = useState<{ id: string; before: ConditionSettings } | null>(null);
  // Back from a stage, the list of stages is open again
  const [first, setFirst] = useState('mode');
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; reload: boolean } | null>(null);
  const [run, setRun] = useState(0);

  useEffect(() => {
    let active = true;
    (async () => loadConditionSettings(campaignId, await ensureCampaignKeys(campaignId, identity), identity))()
      .then((loaded) => {
        if (!active) return;
        setOpened(loaded);
        setDraft(structuredClone(loaded.settings));
        setError(null);
        setFailed(false);
      })
      .catch((err) => {
        console.error('[conditions] Loading failed:', err);
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [campaignId, identity, run]);

  const changed = opened !== null && draft !== null && JSON.stringify(draft) !== JSON.stringify(opened.settings);
  const save = async (): Promise<boolean> => {
    if (!opened || !draft) return false;
    setError(null);
    const settings = normalizeConditions(draft);
    if (!settings) {
      setError({ text: t.invalid, reload: false });
      return false;
    }
    setBusy(true);
    try {
      const keys = await ensureCampaignKeys(campaignId, identity);
      const next = await saveConditionSettings(campaignId, settings, opened, keys, identity);
      setOpened(next);
      setDraft(structuredClone(next.settings));
      showToast(t.saved);
      // The material rule needs the materials: add the package where it is missing
      if (settings.mode !== 'off' && settings.repair?.materials) {
        materialTexts()
          .then((texts) => addMaterialPack(campaignId, keys, identity, texts))
          .then((count) => count > 0 && showToast(formatMessage(t.materialsAdded, { count })))
          .catch((err) => {
            console.error('[conditions] Adding the repair materials failed:', err);
            showToast(t.materialsAddFailed, 'danger');
          });
      }
      return true;
    } catch (err) {
      console.error('[conditions] Saving failed:', err);
      const conflict = err instanceof ContentRequestError && err.status === 409;
      setError({ text: conflict ? t.conflict : t.saveFailed, reload: conflict });
      return false;
    } finally {
      setBusy(false);
    }
  };
  const discard = () => {
    if (opened) setDraft(structuredClone(opened.settings));
    setError(null);
  };
  useSettingsUnit({ changed, save, discard });

  if (failed) return <Alert tone="danger">{t.loadFailed}</Alert>;
  if (!opened || !draft) return <p className="realm-setup-note">{t.loading}</p>;

  const update = (patch: Partial<ConditionSettings>) => setDraft((current) => (current ? { ...current, ...patch } : current));
  const repair = repairRules(draft);
  const setRepair = (patch: Partial<RepairRules>) => update({ repair: { ...repair, ...patch } });

  // Own stages, or the quality stages above the fixed wear stages of the standard mode
  const own = draft.mode === 'custom';
  const quality = draft.quality ?? STANDARD_QUALITY.map((stage) => ({ ...stage }));
  const editable = own ? draft.stages : quality;
  const setList = (stages: ConditionStage[]) => update(own ? { stages } : { quality: stages });
  const fewest = own ? CONDITION_LIMITS.stages.min : 1;
  const most = own ? CONDITION_LIMITS.stages.max : CONDITION_LIMITS.quality;

  const index = view ? editable.findIndex((stage) => stage.id === view.id) : -1;
  if (view && index >= 0) {
    const stage = editable[index];
    const move = (by: -1 | 1) => () => {
      const stages = editable.filter((_, i) => i !== index);
      stages.splice(index + by, 0, stage);
      setList(stages);
    };
    return (
      <SubView title={stage.name?.trim() || (stage.name === undefined ? stageName(stage, t.stages) : t.newStage)} detail={t.editStage} back={t.back} apply={t.apply} cancel={dictionary.currencies.cancel} onCancel={() => setDraft(view.before)} onClose={() => { setFirst('stages'); setView(null); }}>
        <StageView
          stage={stage}
          quality={!own}
          dictionary={dictionary}
          onChange={(patch) => setList(editable.map((entry, i) => (i === index ? { ...entry, ...patch } : entry)))}
          onUp={index > 0 ? move(-1) : null}
          onDown={index < editable.length - 1 ? move(1) : null}
          onRemove={
            editable.length > fewest
              ? () => {
                  setList(editable.filter((_, i) => i !== index));
                  window.history.back();
                }
              : null
          }
        />
      </SubView>
    );
  }

  const addStage = () => {
    const id = newStageId();
    setView({ id, before: draft });
    setList(own ? [...draft.stages, { id, name: '', value: 50, armor: 25, weapon: 25, unusable: false }] : [{ id, name: '', value: 120, armor: 0, weapon: 0, unusable: false }, ...quality]);
  };

  const stages = activeStages(draft);
  const start = defaultStage(stages);
  const folds: Fold[] = [
    {
      key: 'mode',
      title: t.mode,
      summary: t.modes[draft.mode],
      content: <ChoiceList label={t.mode} value={draft.mode} onChange={(mode) => update({ mode })} options={CONDITION_MODES.map((value) => ({ value, label: t.modes[value], hint: t.modeHints[value] }))} />,
    },
  ];
  if (draft.mode !== 'off') {
    folds.push(
      {
        key: 'stages',
        title: t.stage,
        summary: formatMessage(t.summaries.stages, { first: stageName(stages[0], t.stages), last: stageName(stages[stages.length - 1], t.stages), count: stages.length }),
        content: (
          <div className="space-y-2">
            <p className="realm-setup-note">{t.tableCaption}</p>
            <div className="realm-surface realm-setup-rows">
              {stages.map((stage) => {
                const label = stageName(stage, t.stages) || t.newStage;
                const line = stageLine(stage, stage === start, t);
                // The wear stages of the standard mode are fixed
                return own || quality.some((entry) => entry.id === stage.id) ? (
                  <OpenRow key={stage.id} label={label} hint={line} onClick={() => setView({ id: stage.id, before: draft })} />
                ) : (
                  <SetupRow key={stage.id} label={label} hint={line}>{null}</SetupRow>
                );
              })}
            </div>
            <div className="realm-setup-under">
              <Button variant="ghost" size="sm" icon="plus" disabled={editable.length >= most} onClick={addStage}>
                {own ? t.addStage : t.addQuality}
              </Button>
              {(own || draft.quality) && (
                <Button variant="ghost" size="sm" icon="rotate-ccw" onClick={() => update(own ? { stages: STANDARD_STAGES.map((stage) => ({ ...stage })) } : { quality: undefined })}>
                  {own ? t.copyStandard : t.resetQuality}
                </Button>
              )}
            </div>
            {!own && <p className="realm-setup-note">{t.qualityHint}</p>}
          </div>
        ),
      },
      {
        key: 'wear',
        title: t.wear,
        summary: formatMessage(draft.weaponPenalty ? t.summaries.withPenalty : t.summaries.withoutPenalty, { wear: t.wears[draft.wear] }),
        content: (
          <div className="space-y-4">
            <ChoiceList label={t.wear} value={draft.wear} onChange={(wear) => update({ wear })} options={WEAR_MODES.map((value) => ({ value, label: t.wears[value], hint: t.wearHints[value] }))} />
            <div className="realm-surface realm-setup-rows">
              <Toggle label={t.weaponPenalty} description={t.weaponPenaltyHint} checked={draft.weaponPenalty} onChange={(weaponPenalty) => update({ weaponPenalty })} />
            </div>
          </div>
        ),
      },
      {
        key: 'repair',
        title: t.repairRules,
        summary: repairSummary(repair, t),
        content: (
          <div className="space-y-4">
            <div className="realm-surface realm-setup-rows">
              <Toggle label={t.repairTools} description={t.repairToolsHint} checked={repair.tools} onChange={(tools) => setRepair({ tools })} />
              <Toggle label={t.repairSpells} description={t.repairSpellsHint} checked={repair.spells} onChange={(spells) => setRepair({ spells })} />
              <Toggle
                label={t.repairMaterials}
                description={t.repairMaterialsHint}
                checked={repair.materials === true}
                disabled={!repair.tools}
                onChange={(materials) => {
                  const { materials: _drop, ...rest } = repair;
                  update({ repair: materials ? { ...rest, materials: true } : rest });
                }}
              />
              {!repair.materials && (
                <SetupRow label={t.repairCost} hint={t.repairCostHint}>
                  <NumberStepper value={repair.costPercent} min={0} max={100} onChange={(costPercent) => setRepair({ costPercent })} label={t.repairCost} decreaseLabel={formatMessage(t.less, { label: t.repairCost })} increaseLabel={formatMessage(t.more, { label: t.repairCost })} typeable />
                </SetupRow>
              )}
            </div>
            <div className="space-y-1">
              <p className="realm-field-label">{t.repairRest}</p>
              <SegmentedControl className="realm-setup-segments" label={t.repairRest} value={repair.rest} onChange={(rest) => setRepair({ rest })} options={REPAIR_RESTS.map((value) => ({ value, label: t.repairRests[value] }))} />
              <p className="realm-setup-note">{t.repairRestHints[repair.rest]}</p>
            </div>
          </div>
        ),
      },
    );
  }

  return (
    <>
      <div className="realm-setup-beside">
        <div className="space-y-5">
          {opened.rekeyRequired && <Alert tone="warning">{t.unreadable}</Alert>}
          {error && (
            <Alert
              tone="danger"
              title={t.failedTitle}
              action={error.reload && (
                <Button variant="ghost" size="sm" onClick={() => setRun((count) => count + 1)}>
                  {t.reload}
                </Button>
              )}
            >
              {error.text}
            </Alert>
          )}
          <div className="space-y-1">
            <p className="realm-setup-note">
              <Tag variant="gold">{dictionary.ui.houseRule}</Tag> {t.houseRuleCallout}
            </p>
            <p className="realm-setup-note">{t.intro}</p>
          </div>
          <Folds folds={folds} open={!wide} first={first} />
          {draft.mode !== 'off' && <p className="realm-setup-note">{t.durabilityNote}</p>}
        </div>
        <div className="realm-setup-beside__picture" aria-hidden="true">
          <Artwork id="place-shop" sizes="15rem" />
        </div>
      </div>
      <SettingsActions label={t.save} busy={busy} disabled={!changed} onSave={() => void save()} other={changed ? { label: actions.discard, onClick: discard, danger: true } : null} />
    </>
  );
}
