/**
 * Target rows of an action (plan 20261215_plan_encounter_gui.md, G1; redesign,
 * stage 7): the combatant's picture, its name, its side and how it is doing. Players see
 * the health description of monsters and NPCs (values only once revealed),
 * DM roles their hit points and Armor Class. Defeated targets move to the
 * end and are greyed out. One target is chosen with a circle, several with a
 * box, so the choice never depends on colour alone.
 */
import type { CharacterPicture } from './useCharacterPortraits';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import { formatMessage } from '../../lib/ui/format';
import { isUnknown, type Combatant } from '../../lib/encounters/state';
import { chooseByArrow } from '../../lib/ui/choice-group';
import Icon from '../base/Icon';
import CombatantAvatar from './CombatantAvatar';
import '../../styles/fight.css';

/** How far a target is, on the track of a pursuit; `out`: nothing gets there */
export interface TargetNote {
  text: string;
  out: boolean;
}

interface TargetPickerProps {
  dictionary: TranslationDictionary;
  pool: readonly Combatant[];
  chosen: readonly string[];
  isDm: boolean;
  portraits: ReadonlyMap<string, CharacterPicture>;
  label: string;
  /** Only one can be aimed at */
  single?: boolean;
  onToggle: (pid: string) => void;
  noteOf?: (item: Combatant) => TargetNote | null;
}

/** How a combatant is doing, as far as the reader may know it */
export function conditionText(item: Combatant, isDm: boolean, dictionary: TranslationDictionary): string {
  const t = dictionary.encounters.run;
  if (item.kind === 'pc') {
    if (!item.pc) return '';
    const hp = formatMessage(t.hpValue, { hp: item.pc.hp, hpMax: item.pc.hpMax });
    const temp = item.pc.temp > 0 ? ` ${formatMessage(t.hpTemp, { temp: item.pc.temp })}` : '';
    return `${hp}${temp}${item.pc.dead ? `, ${t.dead}` : item.pc.dying ? `, ${t.dying}` : ''}`;
  }
  if (isDm && item.hp) {
    const ac = item.stats?.ac != null ? `, ${formatMessage(t.secretAc, { ac: item.stats.ac })}` : '';
    return `${formatMessage(t.hpValue, { hp: item.hp.hp, hpMax: item.hp.hpMax })}${ac}`;
  }
  if (item.revealed) return formatMessage(t.values, { ac: item.revealed.ac, hp: item.revealed.hp, hpMax: item.revealed.hpMax });
  return t.health[item.health];
}

export default function TargetPicker({ dictionary, pool, chosen, isDm, portraits, label, single = false, onToggle, noteOf }: TargetPickerProps) {
  const sides = dictionary.encounters.sides;
  // Standing targets first; the order of the fight stays within each group
  const ordered = [...pool.filter((item) => item.health !== 'defeated'), ...pool.filter((item) => item.health === 'defeated')];
  return (
    <div className="realm-surface realm-list-rule realm-picture-rows" role={single ? 'radiogroup' : 'group'} aria-label={label}>
      {ordered.map((item) => {
        const defeated = item.health === 'defeated';
        const state = conditionText(item, isDm, dictionary);
        const note = noteOf?.(item);
        const on = chosen.includes(item.pid);
        return (
          <div key={item.pid}>
            <button
              type="button"
              role={single ? 'radio' : 'checkbox'}
              aria-checked={on}
              className="realm-picture-rows__link realm-fight-target"
              data-defeated={defeated || undefined}
              disabled={note?.out && !on}
              onKeyDown={single ? chooseByArrow : undefined}
              onClick={() => (single && on ? undefined : onToggle(item.pid))}
            >
              <CombatantAvatar combatant={item} portraits={portraits} size="sm" className="realm-fight-portrait" />
              <span className="min-w-0 flex-1">
                <span className="realm-picture-rows__name">{item.name}</span>
                <span className="realm-picture-rows__detail">{(item.faction ? [state, item.faction.name] : isUnknown(item) ? [state] : [sides[item.side], state]).filter(Boolean).join(', ')}</span>
                {note && <span className={`realm-picture-rows__detail ${note.out ? 'text-warning' : ''}`}>{note.text}</span>}
              </span>
              <span className="realm-fight-mark" aria-hidden="true">
                <Icon name="check" />
              </span>
            </button>
          </div>
        );
      })}
    </div>
  );
}
