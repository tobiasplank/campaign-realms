/**
 * The window in which players roll initiative (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 3): opens when a fight or pursuit begins and for characters who join later.
 * What it shows after the roll comes from the fight's state, so a roll a DM
 * role made for the player shows as well.
 */
import type { CharacterPicture } from './useCharacterPortraits';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import Icon from '../base/Icon';
import NumberStepper from '../base/NumberStepper';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import '../../i18n/parts/encounters';
import '../../i18n/parts/fightStart';
import type { TranslationDictionary } from '../../i18n/en';
import { stillRolling, stillRollingText } from '../../lib/encounters/lobby';
import type { FightReader } from '../../lib/encounters/reader';
import type { Combatant, EncounterState } from '../../lib/encounters/state';
import { formatModifier } from '../../lib/play/dice';
import { formatMessage } from '../../lib/ui/format';
import CombatantAvatar from './CombatantAvatar';
import type { InitiativeCall } from './useInitiativeCall';
import '../../styles/fight.css';

interface InitiativeDialogProps {
  dictionary: TranslationDictionary;
  lang: string;
  call: InitiativeCall;
  state: EncounterState;
  you: FightReader;
  portraits: ReadonlyMap<string, CharacterPicture>;
  /** The modifier of the sheet; undefined where it can't be read */
  sheetMod: (item: Combatant) => number | undefined;
  /** Modifiers the player set by hand, by pid */
  mods: Readonly<Record<string, number>>;
  onMod: (pid: string, value: number) => void;
  /** Sends right now */
  busy: boolean;
  /** Nothing can be sent */
  locked: boolean;
  onRoll: () => void;
  onClose: () => void;
}

/** `+3`, `−1` or `+0`, so a roll always names its modifier */
const signed = (value: number) => formatModifier(value) || '+0';

export default function InitiativeDialog({ dictionary, lang, call, state, you, portraits, sheetMod, mods, onMod, busy, locked, onRoll, onClose }: InitiativeDialogProps) {
  const t = dictionary.fightStart.initiative;
  const run = dictionary.encounters.run;
  // In the order asked: the rolls sort the combatants anew
  const own = call.pids.flatMap((pid) => state.combatants.find((item) => item.pid === pid) ?? []);
  const waiting = own.filter((item) => item.initiative === null);
  const modOf = (item: Combatant) => sheetMod(item) ?? mods[item.pid] ?? 0;
  const only = own.length === 1 ? own[0]! : null;
  const done = waiting.length === 0;
  const others = stillRolling(state.combatants);

  const rolledText = (item: Combatant) => {
    const mod = signed(item.initMod);
    if (item.dice.length > 1) return formatMessage(t.rolledLow, { high: Math.max(...item.dice), low: Math.min(...item.dice), mod });
    return formatMessage(sheetMod(item) === item.initMod ? t.rolled : t.rolledPlain, { die: item.dice[0] ?? '', mod });
  };
  const stepper = (item: Combatant) =>
    sheetMod(item) === undefined && (
      <NumberStepper value={modOf(item)} min={-5} max={15} onChange={(value) => onMod(item.pid, value)} label={run.modifier} decreaseLabel={run.modLess} increaseLabel={run.modMore} format={signed} />
    );
  const die = (value: string, rolled: boolean) => (
    <div key={rolled ? 'rolled' : 'open'} className="realm-initiative-die mx-auto" data-rolled={rolled ? 'true' : undefined} aria-hidden="true">
      <b>{value}</b>
      <span>{`${dictionary.characters.rolls.dieSymbol}20`}</span>
    </div>
  );

  return (
    <Dialog
      open
      title={t.titles[call.mode]}
      icon={call.mode === 'pursuit' ? 'footprints' : 'swords'}
      closeLabel={dictionary.ui.close}
      onClose={onClose}
      footer={
        done ? (
          <Button variant="primary" onClick={onClose}>
            {dictionary.ui.close}
          </Button>
        ) : (
          <Button variant="primary" icon="dices" busy={busy} disabled={locked} onClick={onRoll}>
            {waiting.length === 1 ? formatMessage(t.roll, { mod: signed(modOf(waiting[0]!)) }) : waiting.length === 2 ? t.rollBoth : t.rollMany}
          </Button>
        )
      }
    >
      <div className="space-y-3 text-center" aria-live="polite">
        {!done && die('?', false)}
        {done && only && die(String(Math.min(...only.dice)), true)}
        <p className="realm-fight-heading realm-fight-heading--action">{done ? (only ? formatMessage(t.result, { value: only.initiative ?? '' }) : t.results) : only ? t.ask : t.askMany}</p>
        {only ? (
          <>
            <p className="text-sm text-fg-secondary">{done ? rolledText(only) : t.hint}</p>
            {!done && only.surprised && <p className="text-sm text-warning">{t.surprised}</p>}
            {!done && stepper(only)}
          </>
        ) : (
          <ul className="realm-surface realm-list-rule realm-picture-rows text-left">
            {own.map((item) => (
              <li key={item.pid}>
                <CombatantAvatar combatant={item} portraits={portraits} size="sm" plain className="realm-fight-portrait" />
                <span className="realm-picture-rows__name min-w-24 flex-1">{item.name}</span>
                {item.initiative !== null ? (
                  <span className="text-right text-sm text-fg-secondary">
                    <strong className="block text-fg">{formatMessage(t.result, { value: item.initiative })}</strong>
                    <span className="block text-xs">{rolledText(item)}</span>
                  </span>
                ) : (
                  (stepper(item) || <span className="text-sm text-fg-secondary">{item.surprised ? formatMessage(t.withDisadvantage, { mod: signed(modOf(item)) }) : signed(modOf(item))}</span>)
                )}
              </li>
            ))}
          </ul>
        )}
        {!done && waiting.some((item) => sheetMod(item) === undefined) && <p className="text-xs text-fg-secondary">{t.modifierHint}</p>}
        {done && call.mode !== 'late' && others.length > 0 && (
          <p className="flex items-center justify-center gap-1.5 text-sm text-warning">
            <Icon name="hourglass" className="shrink-0" />
            {stillRollingText(others, dictionary.encounters.lobby.stillRolling, you, lang)}
          </p>
        )}
      </div>
    </Dialog>
  );
}
