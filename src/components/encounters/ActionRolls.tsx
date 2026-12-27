/**
 * What the actor did and rolled this turn (phase E5; split from
 * EncounterAttacks.tsx): the last tab of the action panel.
 */
import Icon from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characters';
import '../../i18n/parts/encounters';
import type { ActRecord, AttackRecord, Combatant } from '../../lib/encounters/state';
import type { Say } from '../../lib/ui/address';
import ActionResult from './ActionResult';
import { ACT_ICONS } from './logSymbols';
import '../../styles/fight.css';

interface ActionRollsProps {
  dictionary: TranslationDictionary;
  actor: Combatant;
  /** Standard actions the actor took this turn (S2) */
  actsThisTurn: readonly ActRecord[];
  /** What the actor rolled this turn (reactions included) */
  rolled: readonly AttackRecord[];
  say: Say;
  busy: boolean;
  onDamage: (record: AttackRecord) => void;
  /** The hint when the weapon's mastery comes into play */
  noteOf: (record: AttackRecord) => string | undefined;
}

export default function ActionRolls({ dictionary, actor, actsThisTurn, rolled, say, busy, onDamage, noteOf }: ActionRollsProps) {
  const t = dictionary.encounters.attack;
  const sheetTexts = dictionary.characters.sheet.actions;
  return (
    <>
        {actsThisTurn.length > 0 && (
          <ul className="mb-2 flex flex-wrap gap-1.5">
            {actsThisTurn.map((record) => (
              <li key={record.seq} className="realm-economy-chip">
                <Icon name={ACT_ICONS[record.action]} />
                {record.target ? say(t.actLineTarget, { name: actor.pid, target: record.target }, { action: sheetTexts[record.action].name }) : say(t.actLine, { name: actor.pid }, { action: sheetTexts[record.action].name })}
              </li>
            ))}
          </ul>
        )}
        {rolled.length === 0 ? (
          actsThisTurn.length === 0 && <p className="text-sm text-fg-muted">{t.tabs.noRolls}</p>
        ) : (
          <ul className="grid gap-2 @md:grid-cols-2" aria-live="polite">
            {rolled.map((record) => (
              <ActionResult key={`${record.seq}:${record.target}`} record={record} dictionary={dictionary} say={say} busy={busy} onDamage={onDamage} note={noteOf(record)} />
            ))}
          </ul>
        )}
    </>
  );
}
