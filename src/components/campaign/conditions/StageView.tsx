/**
 * A stage of wear in the campaign settings (phase L1): name, what it costs in
 * worth, Armor Class and damage, its quality bonus by rarity and its place.
 */
import Button from '../../base/Button';
import NumberField from '../../base/NumberField';
import TextField from '../../base/TextField';
import Toggle from '../../base/Toggle';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/items';
import '../../../i18n/parts/vocabulary';
import { CONDITION_LIMITS, ITEM_TIERS, STAGE_BONUS_MAX, isStandardStage, type ConditionStage, type ItemTier, type TierBonus } from '../../../lib/items/conditions';
import '../../../styles/campaign-setup.css';

interface StageViewProps {
  stage: ConditionStage;
  /** Quality stages are never unusable */
  quality: boolean;
  dictionary: TranslationDictionary;
  onChange: (patch: Partial<ConditionStage>) => void;
  onUp: (() => void) | null;
  onDown: (() => void) | null;
  onRemove: (() => void) | null;
}

export default function StageView({ stage, quality, dictionary, onChange, onUp, onDown, onRemove }: StageViewProps) {
  const t = dictionary.itemConditions;
  const tierName = (tier: ItemTier) => (tier === 'mundane' ? t.bonusMundane : dictionary.vocabulary.rarities[tier]);
  const setBonus = (kind: 'damage' | 'armor', tier: ItemTier, amount: number) => {
    const table: TierBonus = { ...(stage.bonus?.[kind] ?? {}) };
    if (amount > 0) table[tier] = amount;
    else delete table[tier];
    const next = { ...(stage.bonus ?? {}), [kind]: table };
    if (Object.keys(table).length === 0) delete next[kind];
    onChange({ bonus: Object.keys(next).length > 0 ? next : undefined });
  };

  return (
    <div className="space-y-6">
      <div className="realm-setup-pair">
        <TextField label={t.stageName} value={stage.name ?? ''} placeholder={isStandardStage(stage.id) ? t.stages[stage.id] : undefined} maxLength={CONDITION_LIMITS.name} onChange={(name) => onChange({ name })} />
        <NumberField label={t.stageValue} value={stage.value} min={0} max={CONDITION_LIMITS.value} onChange={(value) => onChange({ value: value ?? 0 })} />
        <NumberField label={t.stageArmor} value={stage.armor} min={0} max={100} onChange={(armor) => onChange({ armor: armor ?? 0 })} />
        <NumberField label={t.stageWeapon} value={stage.weapon} min={0} max={100} onChange={(weapon) => onChange({ weapon: weapon ?? 0 })} />
      </div>
      {!quality && (
        <div className="realm-surface realm-setup-rows">
          <Toggle label={t.stageUnusable} checked={stage.unusable} onChange={(unusable) => onChange({ unusable })} />
        </div>
      )}
      {!stage.unusable && (
        <section className="space-y-2" aria-labelledby="stage-bonus">
          <h3 id="stage-bonus" className="realm-setup-heading">{t.stageBonus}</h3>
          <p className="realm-setup-note">{t.bonusIntro}</p>
          <div className="realm-surface p-3">
            <table className="realm-setup-table" aria-labelledby="stage-bonus">
              <thead>
                <tr>
                  <th scope="col">{t.bonusRarity}</th>
                  <th scope="col">{t.bonusDamage}</th>
                  <th scope="col">{t.bonusArmor}</th>
                </tr>
              </thead>
              <tbody>
                {ITEM_TIERS.map((tier) => (
                  <tr key={tier}>
                    <th scope="row">{tierName(tier)}</th>
                    {(['damage', 'armor'] as const).map((kind) => (
                      <td key={kind}>
                        <NumberField label={`${tierName(tier)}: ${kind === 'damage' ? t.bonusDamage : t.bonusArmor}`} hideLabel value={stage.bonus?.[kind]?.[tier] ?? 0} min={0} max={STAGE_BONUS_MAX} onChange={(amount) => setBonus(kind, tier, amount ?? 0)} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <div className="realm-setup-under">
        <Button variant="ghost" size="sm" icon="arrow-up" disabled={!onUp} onClick={() => onUp?.()}>
          {t.moveUp}
        </Button>
        <Button variant="ghost" size="sm" icon="arrow-down" disabled={!onDown} onClick={() => onDown?.()}>
          {t.moveDown}
        </Button>
        <Button variant="danger" size="sm" disabled={!onRemove} onClick={() => onRemove?.()}>
          {t.removeStage}
        </Button>
      </div>
    </div>
  );
}
