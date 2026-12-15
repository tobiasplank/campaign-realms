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
import NumberField from '../../base/NumberField';
import SelectField from '../../base/SelectField';
import TextField from '../../base/TextField';
import Tag from '../../base/Tag';
import Toggle from '../../base/Toggle';
import IdentityGate from '../../identity/IdentityGate';
import { getTranslations, type Locale } from '../../../i18n';
import type { TranslationDictionary } from '../../../i18n/en';
import type { Identity } from '../../../lib/crypto/identity';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import { ContentRequestError } from '../../../lib/campaignContent/client';
import {
  CONDITION_LIMITS,
  CONDITION_MODES,
  REPAIR_RESTS,
  STANDARD_STAGES,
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
        {(identity) => <Editor campaignId={campaignId} identity={identity} t={t} />}
      </IdentityGate>
    </section>
  );
}

function Editor({ campaignId, identity, t }: { campaignId: string; identity: Identity; t: Labels }) {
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
  const setStage = (index: number, patch: Partial<ConditionStage>) => update({ stages: draft.stages.map((stage, i) => (i === index ? { ...stage, ...patch } : stage)) });
  const moveStage = (index: number, by: -1 | 1) => {
    const stages = [...draft.stages];
    const [stage] = stages.splice(index, 1);
    stages.splice(index + by, 0, stage);
    update({ stages });
  };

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

  const shown = draft.mode === 'custom' ? draft.stages : STANDARD_STAGES;
  const repair = repairRules(draft);
  const editable = draft.mode === 'custom';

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
          <div className="overflow-x-auto rounded-xl border border-line-subtle bg-surface">
            <table className="w-full text-sm">
              <caption className="sr-only">{t.tableCaption}</caption>
              <thead className="text-left text-xs text-fg-muted">
                <tr className="border-b border-line-subtle">
                  <th scope="col" className="px-3 py-2 font-medium">{t.stageName}</th>
                  <th scope="col" className="px-3 py-2 font-medium">{t.stageValue}</th>
                  <th scope="col" className="px-3 py-2 font-medium">{t.stageArmor}</th>
                  <th scope="col" className="px-3 py-2 font-medium">{t.stageWeapon}</th>
                  <th scope="col" className="px-3 py-2 font-medium">{t.stageUnusable}</th>
                  {editable && <th scope="col" className="px-3 py-2"><span className="sr-only">{t.stage}</span></th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-line-subtle">
                {shown.map((stage, index) => {
                  const label = stageName(stage, t.stages);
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
                              max={100}
                              onChange={(value) => setStage(index, { [field]: value ?? 0 })}
                              className="w-24"
                            />
                          ) : (
                            <span className="font-mono text-fg-secondary">{stage[field]}</span>
                          )}
                        </td>
                      ))}
                      <td className="px-3 py-2">
                        <Checkbox
                          label={`${label}: ${t.stageUnusable}`}
                          hideLabel
                          checked={stage.unusable}
                          disabled={!editable}
                          onChange={(unusable) => setStage(index, { unusable })}
                        />
                      </td>
                      {editable && (
                        <td className="px-3 py-2">
                          <span className="flex justify-end gap-1">
                            <Button variant="ghost" size="sm" icon="arrow-up" aria-label={formatMessage(t.moveUp, { stage: label })} disabled={index === 0} onClick={() => moveStage(index, -1)} />
                            <Button variant="ghost" size="sm" icon="arrow-down" aria-label={formatMessage(t.moveDown, { stage: label })} disabled={index === shown.length - 1} onClick={() => moveStage(index, 1)} />
                            <Button
                              variant="ghost"
                              size="sm"
                              icon="trash"
                              aria-label={formatMessage(t.removeStage, { stage: label })}
                              disabled={shown.length <= CONDITION_LIMITS.stages.min}
                              onClick={() => update({ stages: draft.stages.filter((_, i) => i !== index) })}
                            />
                          </span>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {editable && (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                size="sm"
                icon="plus"
                disabled={draft.stages.length >= CONDITION_LIMITS.stages.max}
                onClick={() => update({ stages: [...draft.stages, { id: newStageId(), name: '', value: 50, armor: 25, weapon: 25, unusable: false }] })}
              >
                {t.addStage}
              </Button>
              <Button variant="ghost" size="sm" icon="rotate-ccw" onClick={() => update({ stages: STANDARD_STAGES.map((stage) => ({ ...stage })) })}>
                {t.copyStandard}
              </Button>
            </div>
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
          <fieldset className="space-y-3 rounded-xl border border-line-subtle bg-surface p-4">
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
