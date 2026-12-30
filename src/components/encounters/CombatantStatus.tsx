/**
 * Conditions, concentration, death saves and limited abilities of one
 * combatant in a running encounter (phase P6d; redesign, stage 7). DM roles
 * change every combatant, players their own characters. Conditions of player
 * characters are booked into the sheet; concentration lives in the encounter;
 * Constitution saves are owed after damage while concentrating.
 */
import { useState } from 'react';
import Button from '../base/Button';
import SelectField from '../base/SelectField';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/encounters';
import '../../i18n/parts/vocabulary';
import { formatMessage } from '../../lib/ui/format';
import { TOGGLE_CONDITIONS, type ToggleCondition } from '../../lib/play/conditions';
import type { Combatant } from '../../lib/encounters/state';
import CombatantResources from './CombatantResources';
import '../../styles/fight.css';

interface CombatantStatusProps {
  item: Combatant;
  dictionary: TranslationDictionary;
  /** The reader may change this combatant and rolls its saves (own character, or DM roles) */
  editable: boolean;
  busy: boolean;
  onCondition: (condition: ToggleCondition, on: boolean) => void;
  onConcentration: (on: boolean) => void;
  onConcentrationSave: (dc: number) => void;
  onDeathSave: () => void;
  /** DM roles: spends or gives back a use of a creature's limited ability; null where nobody may see them */
  onUse: ((key: string, delta: 1 | -1) => void) | null;
}

/** The entry of the list that starts concentration; no condition has this name */
const CONCENTRATION = 'concentration';

export default function CombatantStatus({ item, dictionary, editable, busy, onCondition, onConcentration, onConcentrationSave, onDeathSave, onUse }: CombatantStatusProps) {
  const t = dictionary.encounters.status;
  const names = dictionary.vocabulary.conditions;
  const [adding, setAdding] = useState(false);
  const dying = item.pc?.dying === true;
  const saves = item.pc?.deathSaves;
  const owed = item.concChecks[0];
  const free = TOGGLE_CONDITIONS.filter((condition) => !item.conditions.includes(condition));
  const resources = onUse && item.resources.length > 0;
  const lies = item.conditions.length > 0 || item.concentrating || item.dodging;
  if (!lies && !dying && !editable && !resources) return null;
  const remove = (label: string, onClick: () => void) => editable && <Button className="realm-btn--icon" icon="close" aria-label={label} title={label} disabled={busy} onClick={onClick} />;
  return (
    <section className="space-y-2" aria-label={t.title}>
      {editable && owed !== undefined && (
        <Button variant="primary" fullWidth icon="dices" disabled={busy} onClick={() => onConcentrationSave(owed)}>
          {formatMessage(t.concentrationSave, { dc: owed })}
        </Button>
      )}
      {dying && saves && <p className="text-sm">{formatMessage(t.deathSaves, { successes: saves.successes, failures: saves.failures })}</p>}
      {editable && dying && item.characterId && (
        <Button variant="primary" fullWidth icon="dices" disabled={busy} onClick={onDeathSave}>
          {t.rollDeathSave}
        </Button>
      )}
      <div className="flex items-baseline justify-between gap-3">
        <h4 className="realm-fight-heading">{t.title}</h4>
        {editable && (
          <Button size="sm" icon="plus" aria-expanded={adding} aria-label={t.addCondition} onClick={() => setAdding((open) => !open)}>
            {dictionary.encounters.run.head.add}
          </Button>
        )}
      </div>
      {editable && adding && (
        <SelectField<string>
          label={t.addCondition}
          value=""
          options={[{ value: '', label: t.choose }, ...free.map((condition) => ({ value: condition, label: names[condition] })), ...(item.concentrating ? [] : [{ value: CONCENTRATION, label: t.startConcentration }])]}
          onChange={(value) => {
            setAdding(false);
            const condition = free.find((entry) => entry === value);
            if (condition) onCondition(condition, true);
            else if (value === CONCENTRATION) onConcentration(true);
          }}
          disabled={busy}
        />
      )}
      {lies || resources ? (
        <ul className="realm-surface realm-list-rule realm-fight-states">
          {item.conditions.map((condition) => (
            <li key={condition}>
              <span className="min-w-0 flex-1">{names[condition]}</span>
              {remove(formatMessage(t.removeCondition, { condition: names[condition], name: item.name }), () => onCondition(condition, false))}
            </li>
          ))}
          {item.concentrating && (
            <li>
              <span className="min-w-0 flex-1">{t.concentrating}</span>
              {remove(t.endConcentration, () => onConcentration(false))}
            </li>
          )}
          {item.dodging && <li>{t.dodging}</li>}
          {resources && <CombatantResources item={item} dictionary={dictionary} busy={busy} onUse={onUse} />}
        </ul>
      ) : (
        <p className="text-sm text-fg-secondary">{t.none}</p>
      )}
    </section>
  );
}
