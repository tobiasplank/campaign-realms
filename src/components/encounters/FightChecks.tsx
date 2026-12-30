/**
 * Checks out of the fight (plan 20261229_plan_fight_field.md): every skill,
 * ability check and saving throw of the character, rolled with a tap. The
 * roll shows as on the sheet and goes to the fight's log. Loaded with the
 * panel's first use of checks.
 */
import { useState } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characters';
import '../../i18n/parts/encounters';
import '../../i18n/parts/fightField';
import { trayRollEvent } from '../../lib/encounters/actions';
import { checkGroups, type CheckEntry, type CheckGroup } from '../../lib/encounters/checks';
import type { OutgoingEvent } from '../../lib/encounters/client';
import { signed } from '../../lib/play/dice';
import type { RollEntry } from '../../lib/play/rollLog';
import { formatMessage } from '../../lib/ui/format';
import SegmentedControl from '../base/SegmentedControl';
import { rollDetail, useRoller, type RollConditions } from '../play/useRoller';
import '../../styles/fight.css';
import styles from '../../styles/terms.late.css?url';

export { styles };

interface FightChecksProps {
  dictionary: TranslationDictionary;
  userId: string;
  pid: string;
  name: string;
  /** The checks to show, already narrowed by the search */
  entries: readonly CheckEntry[];
  conditions: RollConditions;
  busy: boolean;
  /** Only DM roles learn of the roll */
  veiled?: boolean;
  onSend: (events: OutgoingEvent[]) => Promise<boolean>;
}

export default function FightChecks({ dictionary, userId, pid, name, entries, conditions, busy, veiled = false, onSend }: FightChecksProps) {
  const { play, rolls, sheet: texts } = dictionary.characters;
  const roller = useRoller(userId, name, dictionary, conditions);
  const [last, setLast] = useState<RollEntry | null>(null);
  const labelOf = (entry: CheckEntry) =>
    entry.kind === 'save' ? formatMessage(play.saveLabel, { ability: entry.name }) : entry.kind === 'check' ? formatMessage(play.checkLabel, { ability: entry.name }) : entry.name;
  const roll = (entry: CheckEntry) => {
    const rolled = roller.d20(entry.kind, labelOf(entry), entry.modifier ?? 0, entry.ability, entry.skill, { booked: true });
    setLast(rolled);
    if (!rolled) return;
    // The log reads as many dice as the formula names: with two d20s it gets the one that counts, and the mode by name
    const mode = rolled.mode === 'normal' ? null : rolls[rolled.mode];
    const event = trayRollEvent({ ...rolled, label: mode ? `${rolled.label} (${mode})` : rolled.label, dice: [rolled.total - rolled.modifier] }, pid);
    if (event) void onSend([veiled ? { scope: 'gm', event } : { scope: 'all', event }]);
  };
  const words = dictionary.fightField.checks;
  const headings: Record<CheckGroup, string> = { often: words.often, more: words.more, skill: texts.skills, check: texts.abilityChecks, save: texts.savingThrows };

  return (
    <div className="space-y-3">
      <SegmentedControl
        options={[
          { value: 'disadvantage' as const, label: play.disadvantage },
          { value: 'normal' as const, label: play.normal },
          { value: 'advantage' as const, label: play.advantage },
        ]}
        value={roller.mode}
        onChange={roller.setMode}
        label={dictionary.encounters.attack.mode}
        className="realm-fight-modes w-full"
      />
      {last && (
        <p className="text-sm" role="status">
          <span>
            {words.result}: {formatMessage(rolls.result, { label: last.label, total: last.total })} <span className="text-fg-secondary">({rollDetail(last, rolls)})</span>
          </span>
        </p>
      )}
      {checkGroups(entries).map(({ group, entries: own }) => (
        <section key={group} className="space-y-2" aria-label={headings[group]}>
          <h4 className="realm-fight-heading">{headings[group]}</h4>
          <div className="realm-surface realm-fight-pairs">
            {own.map((entry) => (
              <button key={entry.key} type="button" disabled={busy} aria-label={`${labelOf(entry)} ${signed(entry.modifier ?? 0)}`} onClick={() => roll(entry)}>
                <span className="min-w-0 flex-1 break-words">{entry.name}</span>
                <span className="realm-fight-pairs__value">{signed(entry.modifier ?? 0).replace('-', '\u2212')}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
