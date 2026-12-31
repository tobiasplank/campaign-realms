/**
 * The fight's action log (plan 20261215_plan_session_one_feedback.md, S3):
 * one entry per action with who acted, what against whom, and per target the
 * d20s with natural die and modifier, the Armor Class or save DC used where
 * the reader may know it, the verdict and the damage once rolled. A result a
 * DM role changed shows as a marked second line. Entries are grouped by
 * round, newest first, and begin with the newest few; filters: all, mine,
 * damage and healing, open. DM roles decide results here, or correct one
 * behind its pencil (redesign, stage 7).
 */
import { useMemo, useState } from 'react';
import Button from '../base/Button';
import Icon from '../base/Icon';
import { later } from '../base/Later';
import type { Locale } from '../../i18n';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/campaign';
import '../../i18n/parts/characters';
import '../../i18n/parts/encounters';
import { settledBeforePause } from '../../lib/encounters/pause';
import { naturalOf, type AttackOutcome } from '../../lib/encounters/events';
import { fightLog, LOG_FILTERS, logCount, type LogAction, type LogFilter } from '../../lib/encounters/fightLog';
import { factionMarkText } from '../../lib/encounters/factionState';
import { NOBODY, type FightReader } from '../../lib/encounters/reader';
import type { AttackRecord, Combatant, EncounterState } from '../../lib/encounters/state';
import { sayTo } from '../../lib/ui/address';
import { formatMessage } from '../../lib/ui/format';
import { LOG_ICONS } from './logSymbols';
import { meant, resultText } from './resultText';
import '../../styles/play.css';
import '../../styles/fight.css';
import '../../styles/campaign.css';

const ChaseLogLine = later(() => import('./ChaseLogLine'));

/** Actions the log shows before someone asks for all */
const LOG_SIZE = 20;

interface FightLogProps {
  dictionary: TranslationDictionary;
  lang: Locale;
  state: EncounterState;
  isDm: boolean;
  busy: boolean;
  /** DM roles: sets or replaces an outcome */
  onResolve: (record: AttackRecord, outcome: AttackOutcome) => void;
  /** Combatants the reader plays; without it the "Mine" filter is left out (fight history) */
  mine?: (item: Combatant) => boolean;
  /** The reader's one character of the fight: "you" instead of its name; the turns keep names */
  you?: FightReader;
}

const pauseTime = (lang: string) => new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' });

export default function FightLog({ dictionary, lang, state, isDm, busy, onResolve, mine, you = NOBODY }: FightLogProps) {
  const t = dictionary.encounters.attack;
  const texts = t.log;
  const [filter, setFilter] = useState<LogFilter>('all');
  const byPid = useMemo(() => new Map(state.combatants.map((item) => [item.pid, item])), [state.combatants]);
  const time = useMemo(() => pauseTime(lang), [lang]);
  const waiting = state.attacks.some((record) => record.outcome === 'pending');
  const hiddenRolls = isDm && (state.rolls.some((roll) => roll.hidden) || state.factionMarks.some((mark) => mark.secret));
  const filters = LOG_FILTERS.filter((value) => (value === 'mine' ? !!mine : value === 'open' ? waiting : value === 'hidden' ? hiddenRolls : true));
  const shown: LogFilter = filters.includes(filter) ? filter : 'all';
  const reader = useMemo(() => ({ mine: (pid: string) => { const item = byPid.get(pid); return !!item && !!mine?.(item); } }), [byPid, mine]);
  const [whole, setWhole] = useState(false);
  /** Every entry the filter lets through; the page draws the newest until someone asks for all */
  const every = useMemo(() => fightLog(state, shown, reader, Infinity), [state, shown, reader]);
  const turns = useMemo(() => (whole ? every : fightLog(state, shown, reader, LOG_SIZE)), [whole, every, state, shown, reader]);
  if (logCount(state) === 0) return null;

  const name = (pid: string) => byPid.get(pid)?.name ?? dictionary.cockpitChat.encounter.someone;
  /** Outside a sentence ("Guard 1, Spear, you") */
  const called = (pid: string) => (you.has(pid) ? texts.you : name(pid));
  const say = sayTo(you, name, lang);
  /** Who acted: a free roll without a combatant was a DM role's or someone's */
  const actorName = (action: LogAction) => (action.pid ? called(action.pid) : action.roll?.byDm ? texts.dm : dictionary.cockpitChat.encounter.someone);
  const actionName = (action: LogAction) => (action.act ? dictionary.characters.sheet.actions[action.act.action].name : action.name);
  const targetsOf = (action: LogAction) => (action.act?.target ? [action.act.target] : action.records.map((record) => record.target));

  const count = every.reduce((sum, turn) => sum + turn.actions.length, 0);
  // One surface per round; what came before the first turn, and reports, which keep no turns, have none
  const rounds: { key: number; heading: string | null; actions: LogAction[] }[] = [];
  for (const turn of turns) {
    const key = turn.pid ? turn.round : 0;
    const last = rounds.at(-1);
    if (last?.key === key) last.actions.push(...turn.actions);
    else rounds.push({ key, heading: turn.pid ? formatMessage(dictionary.cockpitChat.encounter.roundDivider, { round: turn.round }) : state.ended && state.turns.length === 0 ? null : texts.beforeTurns, actions: [...turn.actions] });
  }

  const entry = (action: LogAction) => {
    if (action.pause)
      return (
        <li key={`pause:${action.seq}`} className="text-xs text-fg-secondary">
          <Icon name={LOG_ICONS.pause} className="me-1.5" />
          {formatMessage(dictionary.encounters.pause.log, { from: time.format(new Date(action.pause.pausedAt)), to: action.pause.resumedAt ? time.format(new Date(action.pause.resumedAt)) : '' })}
        </li>
      );
    if (action.mark) {
      const text = factionMarkText(state, action.mark, dictionary.cockpitChat.encounter.factions);
      return (
        text && (
          <li key={`faction:${action.seq}`} className="text-xs">
            <Icon name={action.mark.secret ? 'eye-off' : action.mark.kind === 'reveal' ? 'eye' : LOG_ICONS.faction} className="me-1.5 text-gold" label={action.mark.secret ? texts.hiddenRoll : undefined} />
            {text}
          </li>
        )
      );
    }
    const told = action.chase || action.grab || action.tear;
    return (
      <li key={`${action.kind}:${action.seq}:${action.pid}`}>
        {/* The reader's own lines of a pursuit are whole sentences */}
        {!(told && (!action.pid || you.has(action.pid))) && <b className="block text-xs">{actorName(action)}</b>}
        {told ? (
          <span className="block text-xs">
            <ChaseLogLine action={action} dictionary={dictionary} lang={lang} say={say} />
          </span>
        ) : (
          <span className="block text-xs">{targetsOf(action).length > 0 ? say(meant(action) ? texts.lineFor : texts.line, { targets: targetsOf(action) }, { action: actionName(action) }) : actionName(action)}</span>
        )}
        {action.roll && (
          <span className="flex flex-wrap items-center gap-2 text-xs">
            <RolledDiceView dice={action.roll.roll.dice} mod={action.roll.roll.mod} total={action.roll.total} />
            {action.roll.hidden && (
              <span className="inline-flex items-center gap-1 text-2xs text-fg-secondary">
                <Icon name="eye-off" />
                {texts.hiddenRoll}
              </span>
            )}
          </span>
        )}
        {action.records.map((record) => (
          <RecordLine key={record.target} record={record} target={byPid.get(record.target)} named={action.records.length > 1} nameOf={called} dictionary={dictionary} isDm={isDm && !settledBeforePause(state, record)} busy={busy} onResolve={onResolve} />
        ))}
      </li>
    );
  };

  return (
    <div className="space-y-3">
      {filters.length > 1 && (
        <div className="-mx-2 flex flex-wrap gap-x-1" role="group" aria-label={texts.filter}>
          {filters.map((value) => (
            <button key={value} type="button" className="realm-chip" aria-pressed={shown === value} onClick={() => setFilter(value)}>
              {texts[value]}
            </button>
          ))}
        </div>
      )}
      {rounds.map((round) => (
        <section key={round.key} className="space-y-1.5">
          {round.heading && <h3 className="text-xs font-semibold">{round.heading}</h3>}
          <ol className="realm-surface realm-list-rule realm-fight-log">{round.actions.map(entry)}</ol>
        </section>
      ))}
      {!whole && count > LOG_SIZE && (
        <p className="text-center">
          <Button size="sm" onClick={() => setWhole(true)}>
            {formatMessage(texts.showAll, { count })}
          </Button>
        </p>
      )}
    </div>
  );
}

interface RecordLineProps {
  record: AttackRecord;
  target: Combatant | undefined;
  /** Several targets: the line names its target */
  named: boolean;
  nameOf: (pid: string) => string;
  dictionary: TranslationDictionary;
  isDm: boolean;
  busy: boolean;
  onResolve: (record: AttackRecord, outcome: AttackOutcome) => void;
}

/** One target's result: dice, Armor Class or DC, verdict, damage, DM decisions and a correction */
function RecordLine({ record, target, named, nameOf, dictionary, isDm, busy, onResolve }: RecordLineProps) {
  const t = dictionary.encounters.attack;
  const texts = t.log;
  const abilities = dictionary.rules.abilities;
  const [open, setOpen] = useState(false);
  const first = record.original ? { ...record, outcome: record.original.outcome, applied: record.original.applied } : record;
  // Players learn a creature's Armor Class only when a DM role revealed it
  const ac = record.kind === 'attack' ? (target?.stats?.ac ?? target?.revealed?.ac ?? null) : null;
  const tone = first.outcome === 'void' || first.outcome === 'miss' || first.outcome === 'none' || first.outcome === 'pending' ? 'text-fg-secondary' : first.heals ? 'text-success' : 'text-danger';
  const correct = formatMessage(texts.correct, { name: nameOf(record.target) });
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <p className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-fg-secondary">
          {named && <span>{nameOf(record.target)}</span>}
          {record.kind === 'attack' && <AttackDice record={record} dictionary={dictionary} />}
          {ac !== null && <span>{formatMessage(texts.vsAc, { ac })}</span>}
          {record.kind === 'save' && record.save && (
            <span>
              {record.save.total === null
                ? formatMessage(texts.saveDc, { ability: abilities[record.save.ability], dc: record.save.dc })
                : formatMessage(texts.save, { ability: abilities[record.save.ability], total: record.save.total, dc: record.save.dc })}
            </span>
          )}
          <b className={tone}>{resultText(first, dictionary)}</b>
        </p>
        {isDm && record.kind === 'attack' && <Button className="realm-btn--icon" icon="pencil" aria-expanded={open} aria-label={correct} title={correct} onClick={() => setOpen(!open)} />}
      </div>
      {isDm && record.kind === 'attack' && open && (
        <div className="-mx-2 flex flex-wrap gap-x-1" role="group" aria-label={correct}>
          {(['hit', 'miss', 'half', 'none', 'void'] as const).map((outcome) => (
            <button
              key={outcome}
              type="button"
              className="realm-chip"
              aria-pressed={outcome === 'void' ? undefined : record.outcome === outcome}
              disabled={busy || (outcome === 'half' && record.damage === 0)}
              onClick={() => record.outcome !== outcome && onResolve(record, outcome)}
            >
              {outcome === 'void' ? t.undo : t.outcomes[outcome]}
            </button>
          ))}
        </div>
      )}
      {isDm && record.kind === 'effect' && record.outcome === 'pending' && (
        <span className="flex flex-wrap gap-x-4">
          <Button size="sm" disabled={busy} onClick={() => onResolve(record, 'hit')}>
            {t.applyEffect}
          </Button>
          <Button size="sm" disabled={busy} onClick={() => onResolve(record, 'none')}>
            {t.outcomes.none}
          </Button>
        </span>
      )}
      {record.original && (
        <p className="flex items-center gap-1 text-2xs text-warning">
          <Icon name="pencil" />
          {formatMessage(texts.corrected, { result: resultText(record, dictionary) })}
        </p>
      )}
    </div>
  );
}

/** The d20s of an attack (the dropped one struck through), the modifier and the total */
function AttackDice({ record, dictionary }: { record: AttackRecord; dictionary: TranslationDictionary }) {
  const t = dictionary.encounters.attack;
  const mod = record.total - record.natural;
  // Fight reports keep only the total
  if (!record.dice || !record.mode) return <span className="font-semibold text-fg">{record.total}</span>;
  const keptIndex = record.dice.indexOf(naturalOf(record.mode, record.dice));
  return (
    <span className="inline-flex flex-wrap items-center gap-1 tabular-nums">
      {record.dice.map((die, index) => (
        <span key={index} className="realm-die realm-die--small" data-dropped={record.dice!.length > 1 && index !== keptIndex ? 'true' : undefined} data-crit={die === 20 && index === keptIndex ? 'true' : undefined}>
          {die}
          {record.dice!.length > 1 && index !== keptIndex && <span className="sr-only"> {t.card.dropped}</span>}
        </span>
      ))}
      <span className="text-fg-secondary">{mod >= 0 ? `+ ${mod}` : `- ${Math.abs(mod)}`}</span>
      <span className="font-bold text-fg">= {record.total}</span>
    </span>
  );
}

/** The dice of a free roll, its modifier and the total */
function RolledDiceView({ dice, mod, total }: { dice: readonly number[]; mod: number; total: number }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1 tabular-nums">
      {dice.map((die, index) => (
        <span key={index} className="realm-die realm-die--small">
          {die}
        </span>
      ))}
      {mod !== 0 && <span className="text-fg-secondary">{mod > 0 ? `+ ${mod}` : `- ${Math.abs(mod)}`}</span>}
      <span className="font-bold text-fg">= {total}</span>
    </span>
  );
}
