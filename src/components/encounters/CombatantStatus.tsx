/**
 * Conditions, concentration and death saves of one combatant in a running
 * encounter (phase P6d). DM roles change every combatant, players their own
 * characters. Conditions of player characters are booked into the sheet;
 * concentration lives in the encounter; Constitution saves are owed after
 * damage while concentrating.
 */
import { useState } from 'react';
import Button from '../base/Button';
import Icon from '../base/Icon';
import SelectField from '../base/SelectField';
import Tag from '../base/Tag';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import '../../i18n/parts/vocabulary';
import { formatMessage } from '../../lib/ui/format';
import { TOGGLE_CONDITIONS, type ToggleCondition } from '../../lib/play/conditions';
import type { Combatant } from '../../lib/encounters/state';

interface CombatantStatusProps {
  item: Combatant;
  dictionary: TranslationDictionary;
  /** The reader may change this combatant */
  editable: boolean;
  /** The reader rolls this combatant's saves (own character, or DM roles) */
  rolls: boolean;
  busy: boolean;
  onCondition: (condition: ToggleCondition, on: boolean) => void;
  onConcentration: (on: boolean) => void;
  onConcentrationSave: (dc: number) => void;
  onDeathSave: () => void;
  /** Shows the manual concentration switch (corrections) */
  concentrationToggle?: boolean;
}

export default function CombatantStatus({ item, dictionary, editable, rolls, busy, onCondition, onConcentration, onConcentrationSave, onDeathSave, concentrationToggle = true }: CombatantStatusProps) {
  const t = dictionary.encounters.status;
  const names = dictionary.vocabulary.conditions;
  const [adding, setAdding] = useState('');
  const dying = item.pc?.dying === true;
  const saves = item.pc?.deathSaves;
  const owed = item.concChecks[0];
  const free = TOGGLE_CONDITIONS.filter((condition) => !item.conditions.includes(condition));
  const hasStatus = item.conditions.length > 0 || item.concentrating || item.dodging || dying;
  if (!hasStatus && !editable) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {item.conditions.map((condition) => (
        <Tag key={condition} variant="warning">
          {names[condition]}
          {editable && (
            <button type="button" className="text-warning hover:text-fg" aria-label={formatMessage(t.removeCondition, { condition: names[condition], name: item.name })} disabled={busy} onClick={() => onCondition(condition, false)}>
              <Icon name="close" />
            </button>
          )}
        </Tag>
      ))}
      {item.concentrating && <Tag variant="primary">{t.concentrating}</Tag>}
      {item.dodging && <Tag variant="primary">{t.dodging}</Tag>}
      {dying && saves && <Tag variant="danger">{formatMessage(t.deathSaves, { successes: saves.successes, failures: saves.failures })}</Tag>}

      {rolls && owed !== undefined && (
        <Button size="sm" variant="primary" icon="dices" disabled={busy} onClick={() => onConcentrationSave(owed)}>
          {formatMessage(t.concentrationSave, { dc: owed })}
        </Button>
      )}
      {rolls && dying && item.characterId && (
        <Button size="sm" variant="danger" icon="dices" disabled={busy} onClick={onDeathSave}>
          {t.rollDeathSave}
        </Button>
      )}

      {editable && (
        <>
          <div className="w-full sm:w-44">
            <SelectField<string>
              label={t.addCondition}
              value={adding}
              options={[{ value: '', label: t.choose }, ...free.map((condition) => ({ value: condition, label: names[condition] }))]}
              onChange={(value) => {
                setAdding('');
                if (value) onCondition(value as ToggleCondition, true);
              }}
              disabled={busy}
            />
          </div>
          {concentrationToggle && (
            <Button size="sm" variant="ghost" icon="brain" disabled={busy} onClick={() => onConcentration(!item.concentrating)}>
              {item.concentrating ? t.endConcentration : t.startConcentration}
            </Button>
          )}
        </>
      )}
    </div>
  );
}
