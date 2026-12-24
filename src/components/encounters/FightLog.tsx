/**
 * The fight's action log (plan 20261215_plan_session_one_feedback.md, S3):
 * one entry per action with the actor's picture, the action's symbol and
 * name, the targets' pictures, and per target the d20s with natural die and
 * modifier, the Armor Class or save DC used where the reader may know it,
 * the verdict and the damage once rolled. A result a DM role changed shows
 * as a marked second line. Entries are grouped by round (divider) and turn, newest
 * first; filters: all, mine, damage and healing, open. DM roles decide or
 * correct results here.
 */
import { useMemo, useState } from 'react';
import Icon from '../base/Icon';
import { later } from '../base/Later';
import OrnamentRule from '../base/OrnamentRule';
import type { Locale } from '../../i18n';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/campaign';
import '../../i18n/parts/characters';
import '../../i18n/parts/encounters';
import { settledBeforePause } from '../../lib/encounters/pause';
import { naturalOf, type AttackOutcome } from '../../lib/encounters/events';
import { fightLog, LOG_FILTERS, logActions, type LogAction, type LogFilter } from '../../lib/encounters/fightLog';
import { factionMarkText } from '../../lib/encounters/factionState';
import { NOBODY, type FightReader } from '../../lib/encounters/reader';
import type { AttackRecord, Combatant, EncounterState } from '../../lib/encounters/state';
import type { CharacterPicture } from './useCharacterPortraits';
import { sayTo } from '../../lib/ui/address';
import { formatMessage } from '../../lib/ui/format';
import CombatantAvatar from './CombatantAvatar';
import { LOG_ICONS } from './logSymbols';
import { resultText } from './resultText';
import '../../styles/play.css';
import '../../styles/campaign.css';

const ChaseLogLine = later(() => import('./ChaseLogLine'));

/** Actions the log shows at most */
const LOG_SIZE = 20;

const NO_PORTRAITS: ReadonlyMap<string, CharacterPicture> = new Map();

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
  portraits?: ReadonlyMap<string, CharacterPicture>;
  /** The reader's one character of the fight: "you" instead of its name; the turns keep names */
  you?: FightReader;
}

/** Number of actions in the log, for its heading */
export const logCount = (state: Pick<EncounterState, 'attacks' | 'acts' | 'rolls' | 'selfEffects' | 'factionMarks' | 'chaseMarks' | 'grabs' | 'breaks'>) => logActions(state).filter((action) => action.kind !== 'pause').length;

const pauseTime = (lang: string) => new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' });

export default function FightLog({ dictionary, lang, state, isDm, busy, onResolve, mine, portraits = NO_PORTRAITS, you = NOBODY }: FightLogProps) {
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
  const turns = useMemo(() => fightLog(state, shown, reader, LOG_SIZE), [state, shown, reader]);
  if (logCount(state) === 0) return null;

  const name = (pid: string) => byPid.get(pid)?.name ?? dictionary.cockpitChat.encounter.someone;
  /** Outside a sentence ("Guard 1, Spear, you") */
  const called = (pid: string) => (you.has(pid) ? texts.you : name(pid));
  const say = sayTo(you, name, lang);
  /** Who acted: a free roll without a combatant was a DM role's or someone's */
  const actorName = (action: LogAction) => (action.pid ? called(action.pid) : action.roll?.byDm ? texts.dm : dictionary.cockpitChat.encounter.someone);
  const avatar = (pid: string) => {
    const item = byPid.get(pid);
    return item ? <CombatantAvatar combatant={item} portraits={portraits} size="xs" className="shrink-0" /> : null;
  };
  const actionName = (action: LogAction) => (action.act ? dictionary.characters.sheet.actions[action.act.action].name : action.name);
  const targetsOf = (action: LogAction) => (action.act?.target ? [action.act.target] : action.records.map((record) => record.target));

  return (
    <div className="space-y-2">
      {filters.length > 1 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={texts.filter}>
          {filters.map((value) => (
            <button key={value} type="button" className="realm-filter-chip" aria-pressed={shown === value} onClick={() => setFilter(value)}>
              {texts[value]}
            </button>
          ))}
        </div>
      )}
      <ol className="space-y-3">
        {turns.map((turn, index) => (
          <li key={turn.seq} className="space-y-1.5">
            {/* One divider per round (plan 20261221/02, 2.3), the turns below carry the name alone */}
            {/* A report keeps no turns, so its log has no dividers */}
            {!turn.pid ? !(state.ended && state.turns.length === 0) && <OrnamentRule label={texts.beforeTurns} /> : turns[index - 1]?.round !== turn.round && <OrnamentRule label={formatMessage(dictionary.cockpitChat.encounter.roundDivider, { round: turn.round })} />}
            {turn.pid && (
              <h3 className="flex items-center gap-1.5 text-xs font-semibold text-fg-secondary">
                {avatar(turn.pid)}
                {name(turn.pid)}
              </h3>
            )}
            <ol className="space-y-1.5">
              {turn.actions.map((action) => {
                if (action.pause)
                  return (
                    <li key={`pause:${action.seq}`} className="flex items-start gap-1.5 px-3 py-1 text-xs text-fg-muted">
                      <Icon name={LOG_ICONS.pause} className="mt-0.5 shrink-0" />
                      {formatMessage(dictionary.encounters.pause.log, { from: time.format(new Date(action.pause.pausedAt)), to: action.pause.resumedAt ? time.format(new Date(action.pause.resumedAt)) : '' })}
                    </li>
                  );
                if (action.mark) {
                  const text = factionMarkText(state, action.mark, dictionary.cockpitChat.encounter.factions);
                  return (
                    text && (
                      <li key={`faction:${action.seq}`} className="flex items-start gap-1.5 rounded-lg border border-line-subtle bg-surface px-3 py-2 text-xs font-semibold text-fg">
                        <Icon name={action.mark.secret ? 'eye-off' : action.mark.kind === 'reveal' ? 'eye' : LOG_ICONS.faction} className="mt-0.5 shrink-0 text-accent" label={action.mark.secret ? texts.hiddenRoll : undefined} />
                        {text}
                      </li>
                    )
                  );
                }
                if (action.chase || action.grab || action.tear)
                  return (
                    <li key={`${action.kind}:${action.seq}:${action.pid}`} className="flex items-start gap-2 rounded-lg border border-line-subtle bg-surface px-3 py-2 text-xs">
                      {action.pid ? avatar(action.pid) : <Icon name={LOG_ICONS[action.symbol]} className="mt-0.5 shrink-0 text-gold" />}
                      <span className="min-w-0 flex-1">
                        {/* The reader's own lines are whole sentences */}
                        {action.pid && !you.has(action.pid) && <span className="block font-semibold text-fg">{actorName(action)}</span>}
                        <ChaseLogLine action={action} dictionary={dictionary} lang={lang} say={say} />
                      </span>
                    </li>
                  );
                const targets = targetsOf(action);
                return (
                  <li key={`${action.kind}:${action.seq}`} className="space-y-1 rounded-lg border border-line-subtle bg-surface px-3 py-2 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {action.pid && avatar(action.pid)}
                      <span className="font-semibold text-fg">{actorName(action)}</span>
                      <Icon name={LOG_ICONS[action.symbol]} className="text-accent" label={action.act ? undefined : texts.symbols[action.symbol as keyof typeof texts.symbols]} />
                      <span className="text-fg-secondary">{actionName(action)}</span>
                      {targets.length > 0 && (
                        <>
                          <Icon name="arrow-right" className="text-fg-faint" label={texts.against} />
                          {targets.map((pid) => (
                            <span key={pid} className="inline-flex items-center gap-1">
                              {avatar(pid)}
                              <span className="text-fg-secondary">{called(pid)}</span>
                            </span>
                          ))}
                        </>
                      )}
                    </div>
                    {action.roll && (
                      <div className="flex flex-wrap items-center gap-2">
                        <RolledDiceView dice={action.roll.roll.dice} mod={action.roll.roll.mod} total={action.roll.total} />
                        {action.roll.hidden && (
                          <span className="inline-flex items-center gap-1 text-2xs text-fg-muted">
                            <Icon name="eye-off" />
                            {texts.hiddenRoll}
                          </span>
                        )}
                      </div>
                    )}
                    {action.records.map((record) => (
                      <RecordLine key={record.target} record={record} target={byPid.get(record.target)} named={action.records.length > 1} nameOf={called} dictionary={dictionary} isDm={isDm && !settledBeforePause(state, record)} busy={busy} onResolve={onResolve} />
                    ))}
                  </li>
                );
              })}
            </ol>
          </li>
        ))}
      </ol>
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
  const first = record.original ? { ...record, outcome: record.original.outcome, applied: record.original.applied } : record;
  // Players learn a creature's Armor Class only when a DM role revealed it
  const ac = record.kind === 'attack' ? (target?.stats?.ac ?? target?.revealed?.ac ?? null) : null;
  const tone = first.outcome === 'void' || first.outcome === 'miss' || first.outcome === 'none' ? 'text-fg-muted' : first.heals ? 'text-success' : first.outcome === 'pending' ? 'text-fg-secondary' : 'text-danger';
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        {named && <span className="text-fg-muted">{nameOf(record.target)}</span>}
        {record.kind === 'attack' && <AttackDice record={record} dictionary={dictionary} />}
        {ac !== null && <span className="text-fg-muted">{formatMessage(texts.vsAc, { ac })}</span>}
        {record.kind === 'save' && record.save && (
          <span className="text-fg-muted">
            {record.save.total === null
              ? formatMessage(texts.saveDc, { ability: abilities[record.save.ability], dc: record.save.dc })
              : formatMessage(texts.save, { ability: abilities[record.save.ability], total: record.save.total, dc: record.save.dc })}
          </span>
        )}
        <span className={`font-semibold ${tone}`}>{resultText(first, dictionary)}</span>
        {isDm && record.kind === 'attack' && (
          <span className="flex flex-wrap gap-1">
            {(['hit', 'miss', 'half', 'none', 'void'] as const).map((outcome) => (
              <button
                key={outcome}
                type="button"
                className="realm-filter-chip"
                aria-pressed={outcome === 'void' ? undefined : record.outcome === outcome}
                disabled={busy || (outcome === 'half' && record.damage === 0)}
                onClick={() => record.outcome !== outcome && onResolve(record, outcome)}
              >
                {outcome === 'void' ? t.undo : t.outcomes[outcome]}
              </button>
            ))}
          </span>
        )}
        {isDm && record.kind === 'effect' && record.outcome === 'pending' && (
          <span className="flex flex-wrap gap-1">
            <button type="button" className="realm-filter-chip" disabled={busy} onClick={() => onResolve(record, 'hit')}>
              {t.applyEffect}
            </button>
            <button type="button" className="realm-filter-chip" disabled={busy} onClick={() => onResolve(record, 'none')}>
              {t.outcomes.none}
            </button>
          </span>
        )}
      </div>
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
  if (!record.dice || !record.mode) return <span className="font-mono text-fg">{record.total}</span>;
  const keptIndex = record.dice.indexOf(naturalOf(record.mode, record.dice));
  return (
    <span className="inline-flex flex-wrap items-center gap-1 font-mono">
      {record.dice.map((die, index) => (
        <span key={index} className="realm-die realm-die--small" data-dropped={record.dice!.length > 1 && index !== keptIndex ? 'true' : undefined} data-crit={die === 20 && index === keptIndex ? 'true' : undefined}>
          {die}
          {record.dice!.length > 1 && index !== keptIndex && <span className="sr-only"> {t.card.dropped}</span>}
        </span>
      ))}
      <span className="text-fg-muted">{mod >= 0 ? `+ ${mod}` : `- ${Math.abs(mod)}`}</span>
      <span className="font-bold text-fg">= {record.total}</span>
    </span>
  );
}

/** The dice of a free roll, its modifier and the total */
function RolledDiceView({ dice, mod, total }: { dice: readonly number[]; mod: number; total: number }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1 font-mono">
      {dice.map((die, index) => (
        <span key={index} className="realm-die realm-die--small">
          {die}
        </span>
      ))}
      {mod !== 0 && <span className="text-fg-muted">{mod > 0 ? `+ ${mod}` : `- ${Math.abs(mod)}`}</span>}
      <span className="font-bold text-fg">= {total}</span>
    </span>
  );
}
