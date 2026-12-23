/**
 * Item conditions of a campaign in its settings (phase L1): DM roles switch
 * the house rule on, choose the standard stages or own stages (two to ten,
 * best first), the weapon penalty and the wear mode. Saved as encrypted
 * campaign content of kind `item_conditions`.
 */
import { useEffect, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Checkbox from '../../base/Checkbox';
import Dialog from '../../base/Dialog';
import NumberField from '../../base/NumberField';
import SelectField from '../../base/SelectField';
import TextField from '../../base/TextField';
import Tag from '../../base/Tag';
import Toggle from '../../base/Toggle';
import IdentityGate from '../../identity/IdentityGate';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/base';
import '../../../i18n/parts/identity';
import '../../../i18n/parts/items';
import '../../../i18n/parts/vocabulary';
import type { TranslationDictionary } from '../../../i18n/en';
import type { Identity } from '../../../lib/crypto/identity';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import { ContentRequestError } from '../../../lib/campaignContent/client';
import {
  CONDITION_LIMITS,
  STAGE_BONUS_MAX,
  CONDITION_MODES,
  REPAIR_RESTS,
  STANDARD_QUALITY,
  STANDARD_STAGES,
  STANDARD_WEAR,
  ITEM_TIERS,
  type ItemTier,
  type TierBonus,
  repairRules,
  type RepairRest,
  WEAR_MODES,
  isStandardStage,
  parseConditionSettings,
  stageName,
  type ConditionMode,
  type ConditionSettings,
  type ConditionStage,
  type WearMode,
} from '../../../lib/items/conditions';
import { addMaterialPack } from '../../../lib/items/materialStore';
import { materialTexts } from '../../../lib/items/materialTexts';
import { loadConditionSettings, saveConditionSettings, type OpenConditionSettings } from '../../../lib/items/conditionStore';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';

type Labels = TranslationDictionary['itemConditions'];

interface ConditionEditorProps {
  campaignId: string;
  userId: string;
  lang: Locale;
}

const newStageId = () => `stage-${crypto.randomUUID().slice(0, 8)}`;

/** Which stages the table edits: own stages (custom mode) or the quality stages (standard mode) */
type StageList = 'stages' | 'quality';

const highest = (table: TierBonus | undefined): number => Math.max(0, ...Object.values(table ?? {}));

/** Short line for a stage's quality bonus: the highest damage and Armor Class bonus over all rarities */
function bonusSummary(stage: ConditionStage, t: Labels): string {
  const damage = highest(stage.bonus?.damage);
  const armor = highest(stage.bonus?.armor);
  return damage === 0 && armor === 0 ? t.bonusNone : formatMessage(t.bonusSummary, { damage, armor });
}

/** The quality bonus of one stage by rarity: damage for weapons, Armor Class for armor and Shields */
function BonusDialog({ stage, label, dictionary, onChange, onClose }: { stage: ConditionStage; label: string; dictionary: TranslationDictionary; onChange: (bonus: ConditionStage['bonus']) => void; onClose: () => void }) {
  const t = dictionary.itemConditions;
  const tierName = (tier: ItemTier) => (tier === 'mundane' ? t.bonusMundane : dictionary.vocabulary.rarities[tier]);
  const set = (kind: 'damage' | 'armor', tier: ItemTier, amount: number) => {
    const table: TierBonus = { ...(stage.bonus?.[kind] ?? {}) };
    if (amount > 0) table[tier] = amount;
    else delete table[tier];
    const next = { ...(stage.bonus ?? {}), [kind]: table };
    if (Object.keys(table).length === 0) delete next[kind];
    onChange(Object.keys(next).length > 0 ? next : undefined);
  };
  return (
    <Dialog open title={formatMessage(t.bonusTitle, { stage: label })} description={t.bonusIntro} onClose={onClose} closeLabel={dictionary.ui.close}>
      <table className="w-full text-sm">
        <caption className="sr-only">{formatMessage(t.bonusTitle, { stage: label })}</caption>
        <thead className="text-left text-xs text-fg-muted">
          <tr>
            <th scope="col" className="py-1 pr-3 font-medium">{t.bonusRarity}</th>
            <th scope="col" className="px-2 py-1 font-medium">{t.bonusDamage}</th>
            <th scope="col" className="px-2 py-1 font-medium">{t.bonusArmor}</th>
          </tr>
        </thead>
        <tbody>
          {ITEM_TIERS.map((tier) => (
            <tr key={tier}>
              <th scope="row" className="py-1 pr-3 text-left font-normal text-fg">{tierName(tier)}</th>
              {(['damage', 'armor'] as const).map((kind) => (
                <td key={kind} className="px-2 py-1">
                  <NumberField
                    label={`${tierName(tier)}: ${kind === 'damage' ? t.bonusDamage : t.bonusArmor}`}
                    hideLabel
                    value={stage.bonus?.[kind]?.[tier] ?? 0}
                    min={0}
                    max={STAGE_BONUS_MAX}
                    onChange={(amount) => set(kind, tier, amount ?? 0)}
                    className="w-20"
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </Dialog>
  );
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
  const t = dictionary.itemConditions;
  return (
    <section className="space-y-4" aria-labelledby="settings-item-conditions">
      <div className="space-y-1">
        <h2 id="settings-item-conditions" className="flex flex-wrap items-center gap-2 font-serif text-xl font-bold text-heading">
          {t.heading}
          <Tag variant="gold">{t.houseRuleTag}</Tag>
        </h2>
        <p className="max-w-3xl text-sm text-fg-secondary">{t.intro}</p>
      </div>
      <Alert tone="info" className="max-w-3xl">
        {t.houseRuleCallout}
      </Alert>
      <IdentityGate userId={userId} labels={dictionary.identity} compact>
        {(identity) => <Editor campaignId={campaignId} identity={identity} dictionary={dictionary} />}
      </IdentityGate>
    </section>
  );
}

function Editor({ campaignId, identity, dictionary }: { campaignId: string; identity: Identity; dictionary: TranslationDictionary }) {
  const t = dictionary.itemConditions;
  // Index of the stage whose quality bonus is open in the dialog
  const [bonusOf, setBonusOf] = useState<number | null>(null);
  const [opened, setOpened] = useState<OpenConditionSettings | null>(null);
  const [draft, setDraft] = useState<ConditionSettings | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [run, setRun] = useState(0);

  useEffect(() => {
    let active = true;
    (async () => loadConditionSettings(campaignId, await ensureCampaignKeys(campaignId, identity), identity))()
      .then((loaded) => {
        if (!active) return;
        setOpened(loaded);
        setDraft(structuredClone(loaded.settings));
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

  if (failed) return <Alert tone="danger">{t.loadFailed}</Alert>;
  if (!opened || !draft) return <p className="text-sm text-fg-muted">{t.loading}</p>;

  const changed = JSON.stringify(draft) !== JSON.stringify(opened.settings);
  const update = (patch: Partial<ConditionSettings>) => setDraft((current) => (current ? { ...current, ...patch } : current));
  const save = async () => {
    setError(null);
    const settings = normalizeConditions(draft);
    if (!settings) return setError(t.invalid);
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
    } catch (err) {
      console.error('[conditions] Saving failed:', err);
      setError(err instanceof ContentRequestError && err.status === 409 ? t.conflict : t.saveFailed);
    } finally {
      setBusy(false);
    }
  };

  const repair = repairRules(draft);
  // Rows of the table: own stages, or the editable quality stages above the fixed wear stages
  const quality = draft.quality ?? STANDARD_QUALITY.map((stage) => ({ ...stage }));
  const list: StageList = draft.mode === 'custom' ? 'stages' : 'quality';
  const editableStages = list === 'stages' ? draft.stages : quality;
  const rows = list === 'stages' ? draft.stages : [...quality, ...STANDARD_WEAR];
  const setList = (stages: ConditionStage[]) => update(list === 'stages' ? { stages } : { quality: stages });
  const setStage = (index: number, patch: Partial<ConditionStage>) => setList(editableStages.map((stage, i) => (i === index ? { ...stage, ...patch } : stage)));
  const moveStage = (index: number, by: -1 | 1) => {
    const stages = [...editableStages];
    const [stage] = stages.splice(index, 1);
    stages.splice(index + by, 0, stage);
    setList(stages);
  };
  const minStages = list === 'stages' ? CONDITION_LIMITS.stages.min : 1;
  const maxStages = list === 'stages' ? CONDITION_LIMITS.stages.max : CONDITION_LIMITS.quality;

  return (
    <div className="space-y-5">
      {opened.rekeyRequired && <Alert tone="warning">{t.unreadable}</Alert>}
      <SelectField<ConditionMode>
        label={t.mode}
        value={draft.mode}
        options={CONDITION_MODES.map((mode) => ({ value: mode, label: t.modes[mode] }))}
        onChange={(mode) => update({ mode })}
        hint={t.modeHints[draft.mode]}
        className="max-w-md"
      />

      {draft.mode !== 'off' && (
        <>
          <div className="overflow-x-auto rounded-xl border border-line-subtle realm-surface">
            <table className="w-full text-sm">
              <caption className="sr-only">{t.tableCaption}</caption>
              <thead className="text-left text-xs text-fg-muted">
                <tr className="border-b border-line-subtle">
                  <th scope="col" className="px-3 py-2 font-medium">{t.stageName}</th>
                  <th scope="col" className="px-3 py-2 font-medium">{t.stageValue}</th>
                  <th scope="col" className="px-3 py-2 font-medium">{t.stageArmor}</th>
                  <th scope="col" className="px-3 py-2 font-medium">{t.stageWeapon}</th>
                  <th scope="col" className="px-3 py-2 font-medium">{t.stageBonus}</th>
                  <th scope="col" className="px-3 py-2 font-medium">{t.stageUnusable}</th>
                  <th scope="col" className="px-3 py-2"><span className="sr-only">{t.stage}</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-subtle">
                {rows.map((stage, row) => {
                  const label = stageName(stage, t.stages);
                  // In the standard mode only the quality stages change; the wear stages are fixed
                  const index = row < editableStages.length ? row : -1;
                  const editable = index >= 0;
                  return (
                    <tr key={stage.id}>
                      <td className="px-3 py-2">
                        {editable ? (
                          <TextField
                            label={t.stageName}
                            hideLabel
                            value={stage.name ?? ''}
                            placeholder={isStandardStage(stage.id) ? t.stages[stage.id] : undefined}
                            maxLength={CONDITION_LIMITS.name}
                            onChange={(name) => setStage(index, { name })}
                            className="min-w-[10rem]"
                          />
                        ) : (
                          <span className="text-fg">{label}</span>
                        )}
                      </td>
                      {(['value', 'armor', 'weapon'] as const).map((field) => (
                        <td key={field} className="px-3 py-2">
                          {editable ? (
                            <NumberField
                              label={`${label}: ${field === 'value' ? t.stageValue : field === 'armor' ? t.stageArmor : t.stageWeapon}`}
                              hideLabel
                              value={stage[field]}
                              min={0}
                              max={field === 'value' ? CONDITION_LIMITS.value : 100}
                              onChange={(value) => setStage(index, { [field]: value ?? 0 })}
                              className="w-24"
                            />
                          ) : (
                            <span className="font-mono text-fg-secondary">{stage[field]}</span>
                          )}
                        </td>
                      ))}
                      <td className="px-3 py-2">
                        {editable && !stage.unusable ? (
                          <button type="button" className="realm-details-link text-left" aria-haspopup="dialog" aria-label={formatMessage(t.bonusEdit, { summary: bonusSummary(stage, t), stage: label })} onClick={() => setBonusOf(index)}>
                            {bonusSummary(stage, t)}
                          </button>
                        ) : (
                          <span className="text-fg-secondary">{bonusSummary(stage, t)}</span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <Checkbox
                          label={`${label}: ${t.stageUnusable}`}
                          hideLabel
                          checked={stage.unusable}
                          // Quality stages are never unusable
                          disabled={!editable || list === 'quality'}
                          onChange={(unusable) => setStage(index, { unusable })}
                        />
                      </td>
                      <td className="px-3 py-2">
                        {editable && (
                          <span className="flex justify-end gap-1">
                            <Button variant="ghost" size="sm" icon="arrow-up" aria-label={formatMessage(t.moveUp, { stage: label })} disabled={index === 0} onClick={() => moveStage(index, -1)} />
                            <Button variant="ghost" size="sm" icon="arrow-down" aria-label={formatMessage(t.moveDown, { stage: label })} disabled={index === editableStages.length - 1} onClick={() => moveStage(index, 1)} />
                            <Button
                              variant="ghost"
                              size="sm"
                              icon="trash"
                              aria-label={formatMessage(t.removeStage, { stage: label })}
                              disabled={editableStages.length <= minStages}
                              onClick={() => setList(editableStages.filter((_, i) => i !== index))}
                            />
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {list === 'quality' && <p className="max-w-3xl text-2xs text-fg-muted">{t.qualityHint}</p>}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              icon="plus"
              disabled={editableStages.length >= maxStages}
              onClick={() =>
                list === 'stages'
                  ? setList([...draft.stages, { id: newStageId(), name: '', value: 50, armor: 25, weapon: 25, unusable: false }])
                  : setList([{ id: newStageId(), name: '', value: 120, armor: 0, weapon: 0, unusable: false }, ...quality])
              }
            >
              {list === 'stages' ? t.addStage : t.addQuality}
            </Button>
            {list === 'stages' ? (
              <Button variant="ghost" size="sm" icon="rotate-ccw" onClick={() => update({ stages: STANDARD_STAGES.map((stage) => ({ ...stage })) })}>
                {t.copyStandard}
              </Button>
            ) : (
              draft.quality && (
                <Button variant="ghost" size="sm" icon="rotate-ccw" onClick={() => update({ quality: undefined })}>
                  {t.resetQuality}
                </Button>
              )
            )}
          </div>
          {bonusOf !== null && editableStages[bonusOf] && (
            <BonusDialog
              stage={editableStages[bonusOf]}
              label={stageName(editableStages[bonusOf], t.stages)}
              dictionary={dictionary}
              onChange={(bonus) => setStage(bonusOf, { bonus })}
              onClose={() => setBonusOf(null)}
            />
          )}
          <Toggle label={t.weaponPenalty} description={t.weaponPenaltyHint} checked={draft.weaponPenalty} onChange={(weaponPenalty) => update({ weaponPenalty })} />
          <SelectField<WearMode>
            label={t.wear}
            value={draft.wear}
            options={WEAR_MODES.map((wear) => ({ value: wear, label: t.wears[wear] }))}
            onChange={(wear) => update({ wear })}
            hint={t.wearHints[draft.wear]}
            className="max-w-md"
          />
          <fieldset className="space-y-3 rounded-xl border border-line-subtle realm-surface p-4">
            <legend className="px-1 text-sm font-medium text-fg">{t.repairRules}</legend>
            <Toggle label={t.repairTools} description={t.repairToolsHint} checked={repair.tools} onChange={(tools) => update({ repair: { ...repair, tools } })} />
            <Toggle label={t.repairSpells} description={t.repairSpellsHint} checked={repair.spells} onChange={(spells) => update({ repair: { ...repair, spells } })} />
            <SelectField<RepairRest>
              label={t.repairRest}
              value={repair.rest}
              options={REPAIR_RESTS.map((rest) => ({ value: rest, label: t.repairRests[rest] }))}
              onChange={(rest) => update({ repair: { ...repair, rest } })}
              className="max-w-md"
            />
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
              <NumberField label={t.repairCost} value={repair.costPercent} min={0} max={100} onChange={(costPercent) => update({ repair: { ...repair, costPercent: costPercent ?? 0 } })} className="max-w-xs" />
            )}
          </fieldset>
        </>
      )}

      {error && <Alert tone="warning">{error}</Alert>}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" icon="save" busy={busy} disabled={busy || !changed} onClick={() => void save()}>
          {t.save}
        </Button>
        {changed && (
          <Button variant="ghost" icon="rotate-ccw" disabled={busy} onClick={() => setRun((count) => count + 1)}>
            {t.discard}
          </Button>
        )}
      </div>
    </div>
  );
}
