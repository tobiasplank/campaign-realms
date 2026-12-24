/**
 * Target cards of an action (plan 20261215_plan_encounter_gui.md, G1): the
 * combatant's picture, its name, its side and how it is doing. Players see
 * the health description of monsters and NPCs (values only once revealed),
 * DM roles their hit points and Armor Class. Defeated targets move to the
 * end and are greyed out; the chosen ones are pressed buttons, so the choice
 * never depends on colour alone.
 */
import type { CharacterPicture } from './useCharacterPortraits';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import { formatMessage } from '../../lib/ui/format';
import { isUnknown, type Combatant } from '../../lib/encounters/state';
import CombatantAvatar from './CombatantAvatar';
import '../../styles/fight.css';

interface TargetPickerProps {
  dictionary: TranslationDictionary;
  pool: readonly Combatant[];
  chosen: readonly string[];
  isDm: boolean;
  portraits: ReadonlyMap<string, CharacterPicture>;
  label: string;
  onToggle: (pid: string) => void;
}

/** How a combatant is doing, as far as the reader may know it */
export function conditionText(item: Combatant, isDm: boolean, dictionary: TranslationDictionary): string {
  const t = dictionary.encounters.run;
  if (item.kind === 'pc') {
    if (!item.pc) return '';
    const hp = formatMessage(t.hpValue, { hp: item.pc.hp, hpMax: item.pc.hpMax });
    const temp = item.pc.temp > 0 ? ` ${formatMessage(t.hpTemp, { temp: item.pc.temp })}` : '';
    return `${hp}${temp}${item.pc.dead ? ` · ${t.dead}` : item.pc.dying ? ` · ${t.dying}` : ''}`;
  }
  if (isDm && item.hp) {
    const ac = item.stats?.ac != null ? ` · ${formatMessage(t.secretAc, { ac: item.stats.ac })}` : '';
    return `${formatMessage(t.hpValue, { hp: item.hp.hp, hpMax: item.hp.hpMax })}${ac}`;
  }
  if (item.revealed) return formatMessage(t.values, { ac: item.revealed.ac, hp: item.revealed.hp, hpMax: item.revealed.hpMax });
  return t.health[item.health];
}

export default function TargetPicker({ dictionary, pool, chosen, isDm, portraits, label, onToggle }: TargetPickerProps) {
  const sides = dictionary.encounters.sides;
  // Standing targets first; the order of the fight stays within each group
  const ordered = [...pool.filter((item) => item.health !== 'defeated'), ...pool.filter((item) => item.health === 'defeated')];
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,13rem),1fr))] gap-2" role="group" aria-label={label}>
      {ordered.map((item) => {
        const defeated = item.health === 'defeated';
        const state = conditionText(item, isDm, dictionary);
        return (
          <button key={item.pid} type="button" className="realm-target-card" aria-pressed={chosen.includes(item.pid)} data-defeated={defeated ? 'true' : undefined} onClick={() => onToggle(item.pid)}>
            <CombatantAvatar combatant={item} portraits={portraits} size="md" />
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold text-fg">{item.name}</span>
              <span className="block truncate text-2xs text-fg-muted">{(item.faction ? [state, item.faction.name] : isUnknown(item) ? [state] : [sides[item.side], state]).filter(Boolean).join(' · ')}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
