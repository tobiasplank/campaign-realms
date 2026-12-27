/**
 * The fight's log as entries per action (plan
 * 20261215_plan_session_one_feedback.md, S3): the records of one action
 * against several targets become one entry (one save action or effect event,
 * or attack events marked `more`), entries are grouped by round and the turn
 * they happened in, newest first, and filtered for the reader. Free rolls
 * from the dice tray are entries of their own; hidden ones only DM roles see.
 * A pause of the fight stands between the actions before and after it;
 * changes of the factions are entries too (secret ones for DM roles only).
 */
import type { ActAction } from '../play/standardActions';
import type { ActRecord, AttackRecord, BreakRecord, ChaseMark, EncounterState, FactionMark, GrabRecord, PauseRecord, RollRecord } from './state';

/** The symbol of an action in the log */
export type LogSymbol = 'melee' | 'ranged' | 'spell' | 'heal' | 'effect' | 'save' | 'condition' | 'roll' | 'pause' | 'faction' | 'chase' | 'grab' | ActAction;

export interface LogAction {
  seq: number;
  /** Empty for a free roll without a combatant */
  pid: string;
  name: string;
  kind: AttackRecord['kind'] | 'act' | 'roll' | 'pause' | 'faction' | 'chase' | 'grab';
  symbol: LogSymbol;
  /** One per target; empty for standard actions and effects without a target */
  records: AttackRecord[];
  act?: ActRecord;
  roll?: RollRecord;
  pause?: PauseRecord;
  /** A changed relation or a revealed faction */
  mark?: FactionMark;
  /** What happened in a pursuit, a grab with its save, and tearing loose (words: chaseLog.ts) */
  chase?: ChaseMark;
  grab?: GrabRecord;
  tear?: BreakRecord;
}

/** Records only some states carry (reports keep fewer) */
type LogExtras = Partial<Pick<EncounterState, 'selfEffects' | 'pauses' | 'factionMarks' | 'chaseMarks' | 'grabs' | 'breaks'>>;

export interface LogTurn {
  /** Event number that started the turn; 0 before the first turn */
  seq: number;
  /** Whose turn it was; null before the first turn */
  pid: string | null;
  round: number;
  /** Newest first */
  actions: LogAction[];
}

export const LOG_FILTERS = ['all', 'mine', 'hp', 'open', 'hidden'] as const;
export type LogFilter = (typeof LOG_FILTERS)[number];

export function symbolOf(record: AttackRecord): LogSymbol {
  if (record.kind === 'effect') return record.heals ? 'heal' : 'effect';
  if (record.kind === 'save') return record.condition ? 'condition' : 'save';
  if (record.level !== undefined) return 'spell';
  return record.ranged ? 'ranged' : 'melee';
}

/** The actions of the fight in the order they happened */
export function logActions(state: Pick<EncounterState, 'attacks' | 'acts' | 'rolls'> & LogExtras): LogAction[] {
  const actions: LogAction[] = [];
  for (const record of [...state.attacks].sort((a, b) => a.seq - b.seq)) {
    const last = actions.at(-1);
    const sameAction = !!last && last.kind === record.kind && last.pid === record.pid && last.name === record.name && (last.seq === record.seq || (record.more === true && record.kind === 'attack'));
    if (sameAction) last.records.push(record);
    else actions.push({ seq: record.seq, pid: record.pid, name: record.name, kind: record.kind, symbol: symbolOf(record), records: [record] });
  }
  for (const effect of state.selfEffects ?? []) actions.push({ seq: effect.seq, pid: effect.pid, name: effect.name, kind: 'effect', symbol: 'effect', records: [] });
  for (const act of state.acts) actions.push({ seq: act.seq, pid: act.pid, name: act.action, kind: 'act', symbol: act.action, records: [], act });
  for (const roll of state.rolls) actions.push({ seq: roll.seq, pid: roll.pid ?? '', name: roll.label, kind: 'roll', symbol: 'roll', records: [], roll });
  // Between the last event before the pause and the first one after it
  for (const pause of state.pauses ?? []) actions.push({ seq: pause.seq + 0.5, pid: '', name: '', kind: 'pause', symbol: 'pause', records: [], pause });
  for (const mark of state.factionMarks ?? []) actions.push({ seq: mark.seq, pid: '', name: '', kind: 'faction', symbol: 'faction', records: [], mark });
  for (const mark of state.chaseMarks ?? []) actions.push({ seq: mark.seq, pid: mark.kind === 'run' ? mark.run.pid : 'pid' in mark ? mark.pid : '', name: '', kind: 'chase', symbol: 'chase', records: [], chase: mark });
  for (const grab of state.grabs ?? []) actions.push({ seq: grab.seq, pid: grab.pid, name: '', kind: 'grab', symbol: 'grab', records: [], grab });
  for (const tear of state.breaks ?? []) actions.push({ seq: tear.seq, pid: tear.pid, name: '', kind: 'grab', symbol: 'grab', records: [], tear });
  return actions.sort((a, b) => a.seq - b.seq);
}

export interface LogReader {
  /** Combatants the reader plays (own characters; DM roles: every DM-run creature) */
  mine: (pid: string) => boolean;
}

/** Number of actions in the log, for its heading */
export const logCount = (state: Pick<EncounterState, 'attacks' | 'acts' | 'rolls' | 'selfEffects' | 'factionMarks' | 'chaseMarks' | 'grabs' | 'breaks'>) => logActions(state).filter((action) => action.kind !== 'pause').length;

/** Whether an action passes the filter */
export function logMatches(action: LogAction, filter: LogFilter, reader: LogReader): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'mine':
      return (action.pid !== '' && reader.mine(action.pid)) || action.records.some((record) => reader.mine(record.target)) || (!!action.act?.target && reader.mine(action.act.target)) || (!!action.grab && reader.mine(action.grab.target));
    case 'hp':
      return action.records.some((record) => record.applied > 0);
    case 'open':
      return action.records.some((record) => record.outcome === 'pending') || action.grab?.outcome === 'pending';
    case 'hidden':
      return action.roll?.hidden === true || action.mark?.secret === true;
  }
}

/**
 * The newest `limit` actions that pass the filter, grouped by the turn they
 * happened in (newest turn first). Actions before the first turn form a group
 * without a turn.
 */
export function fightLog(state: Pick<EncounterState, 'attacks' | 'acts' | 'rolls' | 'turns'> & LogExtras, filter: LogFilter, reader: LogReader, limit: number): LogTurn[] {
  const shown = logActions(state)
    .filter((action) => logMatches(action, filter, reader))
    .slice(-limit);
  const groups: LogTurn[] = [];
  for (const action of shown) {
    // What gets in the way is sent before the round it is for, and stands at its beginning
    const ahead = action.chase?.kind === 'complication' ? state.turns.find((mark) => mark.seq > action.seq) : undefined;
    const turn = ahead ?? state.turns.findLast((mark) => mark.seq < action.seq);
    const seq = turn?.seq ?? 0;
    const group = groups.at(-1);
    if (group && group.seq === seq) group.actions.push(action);
    else groups.push({ seq, pid: turn?.pid ?? null, round: turn?.round ?? 0, actions: [action] });
  }
  for (const group of groups) group.actions.reverse();
  return groups.reverse();
}
