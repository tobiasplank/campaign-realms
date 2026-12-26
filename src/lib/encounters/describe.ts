/**
 * One line per public encounter event for the cockpit's "Encounter" tab
 * (phase P5d). Only events that took effect are described; names come from
 * the join events.
 */
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../ui/format';
import { formatMeasure } from '../ui/units';
import { rolledTotal, type EncounterEvent, type PublicEvent } from './events';
import { factionMarkText } from './factionState';
import { stateOf } from './openedFights';
import type { Authority } from './state';
import { symbolOf, type LogSymbol } from './fightLog';
import { unknownNames } from './conceal';
import type { CreatureType } from '../srd/schema';

/** The symbol of a line: an action's log symbol or a step of the fight */
export type LineSymbol = LogSymbol | 'start' | 'end' | 'join' | 'leave' | 'initiative' | 'turn' | 'damage' | 'concentration' | 'death' | 'info' | 'resume';

/** How a line's number reads: damage, healing, a critical hit, a miss, a success or a failure */
export type LineTone = 'damage' | 'heal' | 'critical' | 'miss' | 'success' | 'failure' | 'neutral';

export interface EventLine {
  seq: number;
  createdAt: string;
  text: string;
  /** `round`: a new round starts (a divider); `milestone`: start, end, joins; `action`: everything else */
  kind: 'round' | 'milestone' | 'action';
  symbol: LineSymbol;
  /** Who acts and whom it targets (pids), for their pictures */
  actor?: string;
  target?: string;
  /** The number that matters, set apart from the text */
  badge?: { value: string; tone: LineTone };
  /** Round of a `round` line */
  round?: number;
}

export function describeEncounter(
  events: readonly EncounterEvent[],
  authority: Authority,
  t: TranslationDictionary['cockpitChat']['encounter'],
  health: Record<string, string>,
  outcomes: Record<string, string>,
  conditions: Record<string, string> = {},
  abilities: Record<string, string> = {},
  actions: Record<string, { name: string }> = {},
  unknown?: (creatureType: CreatureType | null) => string,
): EventLine[] {
  const derived = stateOf({ events, authority });
  const accepted = new Set(derived.accepted);
  const attacks = new Map(derived.attacks.map((record) => [record.seq, record]));
  const recordOf = (seq: number, target?: string) => derived.attacks.find((record) => record.seq === seq && (target === undefined || record.target === target));
  const names = new Map<string, string>();
  for (const entry of events) if (entry.scope === 'all' && entry.event.t === 'join') for (const item of entry.event.combatants) names.set(item.pid, item.name);
  const name = (pid: string) => names.get(pid) || t.someone;
  // Hidden opponents (G7) show under unknown names; without `unknown` they stay out of the lines until unveiled
  const hiddenJoins = events.flatMap((entry) => (entry.scope === 'all' && entry.event.t === 'join' ? entry.event.combatants.filter((item) => item.hidden) : []));
  if (unknown) for (const [pid, label] of unknownNames(hiddenJoins, unknown)) names.set(pid, label);
  const concealed = new Set<string>();
  const lines: EventLine[] = [];
  let shownRound = 0;
  // Pauses are no events: they stand between the last one before and the first one after them
  const pauses = [...derived.pauses];
  const addPauses = (before: number) => {
    while (pauses.length > 0 && pauses[0].seq < before) {
      const pause = pauses.shift()!;
      lines.push({ seq: pause.seq + 0.3, createdAt: pause.pausedAt, text: t.paused, kind: 'milestone', symbol: 'pause' });
      if (pause.resumedAt) lines.push({ seq: pause.seq + 0.6, createdAt: pause.resumedAt, text: t.resumed, kind: 'milestone', symbol: 'resume' });
    }
  };
  for (const entry of [...events].sort((a, b) => a.seq - b.seq)) {
    addPauses(entry.seq);
    if (entry.scope !== 'all' || !accepted.has(entry.seq)) continue;
    const event = entry.event as PublicEvent;
    if (event.t === 'join' && !unknown) for (const item of event.combatants) if (item.hidden) concealed.add(item.pid);
    if (event.t === 'unveil') {
      concealed.delete(event.pid);
      names.set(event.pid, event.name);
    }
    for (const [index, part] of partsOf(event, entry.seq).entries()) {
      const text = 'pid' in part && part.pid !== undefined && concealed.has(part.pid) ? null : line(part, entry.seq);
      if (text) lines.push({ seq: entry.seq + index / 10, createdAt: entry.createdAt, text, ...meta(part, entry.seq) });
    }
  }
  addPauses(Infinity);
  return lines;

  /** One event may say several things: the end of a pursuit also brings new initiative and the next turn */
  function partsOf(event: PublicEvent, seq: number): PublicEvent[] {
    if (event.t === 'away' && event.init) return [{ t: 'init', pid: event.pid, ...event.init }];
    if (event.t !== 'chaseoff') return [event];
    const turn = derived.turns.find((mark) => mark.seq === seq);
    return [
      event,
      ...(event.rolls ? [{ t: 'inits' as const, rolls: event.rolls.map(([pid, die, mod]) => ({ pid, value: die + mod, dice: [die], mod })) }] : []),
      ...(turn ? [{ t: 'turn' as const, pid: turn.pid, round: turn.round }] : []),
    ];
  }

  /** Symbol, people and number of a line, beside its text */
  function meta(event: PublicEvent, seq: number): Omit<EventLine, 'seq' | 'createdAt' | 'text'> {
    const action = (symbol: LineSymbol, actor?: string, target?: string, badge?: EventLine['badge']) => ({ kind: 'action' as const, symbol, ...(actor !== undefined ? { actor } : {}), ...(target !== undefined ? { target } : {}), ...(badge ? { badge } : {}) });
    const saveTotal = (item: { mode?: string; dice: number[]; mod: number }) => (item.mode === 'advantage' ? Math.max(...item.dice) : item.mode === 'disadvantage' ? Math.min(...item.dice) : item.dice[0]) + item.mod;
    switch (event.t) {
      case 'start':
        return { kind: 'milestone', symbol: 'start' };
      case 'end':
        return { kind: 'milestone', symbol: 'end' };
      case 'join':
      case 'unveil':
        return { kind: 'milestone', symbol: 'join' };
      case 'leave':
        return action('leave', event.pid);
      case 'turn': {
        // A divider only where a new round starts; other turns are plain lines
        const fresh = event.round !== shownRound;
        shownRound = event.round;
        return fresh ? { kind: 'round', symbol: 'turn', actor: event.pid, round: event.round } : action('turn', event.pid);
      }
      case 'init':
        return action('initiative', event.pid, undefined, { value: String(event.value), tone: 'neutral' });
      case 'inits':
      case 'order':
        return action('initiative');
      case 'health':
        return action(event.state === 'defeated' ? 'death' : 'info', event.pid);
      case 'reveal':
      case 'hide':
        return action('info', event.pid);
      case 'pchp':
        return action(event.change === 'damage' ? 'damage' : 'heal', event.pid, undefined, { value: event.change === 'damage' ? `−${event.amount}` : `+${event.amount}`, tone: event.change === 'damage' ? 'damage' : 'heal' });
      case 'pcset':
        return action('heal', event.pid, undefined, { value: String(event.hp), tone: 'neutral' });
      case 'pcundo':
        return action('info');
      case 'attack': {
        const record = attacks.get(seq);
        return action(record ? symbolOf(record) : 'melee', event.pid, event.target, record ? { value: String(record.total), tone: record.critical ? 'critical' : 'neutral' } : undefined);
      }
      case 'saveact':
        return action('save', event.pid, event.targets.length === 1 ? event.targets[0] : undefined);
      case 'save':
        return action('save', event.pid, undefined, { value: String(saveTotal(event)), tone: 'neutral' });
      case 'effect':
        return action(event.heal ? 'heal' : 'effect', event.pid, event.targets.length === 1 ? event.targets[0] : undefined);
      case 'act':
        return action(event.action, event.pid, event.target);
      case 'roll':
        return action('roll', event.pid, undefined, { value: String(rolledTotal(event.roll)), tone: 'neutral' });
      case 'giveup':
      case 'flee':
        return action('info', event.pid);
      case 'lobbymode':
        return action(event.mode === 'open' ? 'info' : 'initiative');
      case 'resolve': {
        const record = recordOf(event.attack, event.target);
        if (!record) return action('info');
        const none = event.outcome === 'miss' || event.outcome === 'none';
        const healing = record.kind === 'effect' && record.heals;
        return action(none ? 'info' : healing ? 'heal' : 'damage', record.pid, record.target, none ? { value: outcomes[event.outcome] ?? event.outcome, tone: 'miss' } : { value: healing ? `+${event.amount}` : `−${event.amount}`, tone: healing ? 'heal' : 'damage' });
      }
      case 'dmg': {
        const record = recordOf(event.attack, event.target);
        return action('damage', record?.pid, record?.target, { value: String(rolledTotal(event.damage)), tone: 'damage' });
      }
      case 'reroll':
        return action('roll', event.pid);
      case 'cond':
        return action('condition', event.pid);
      case 'conc':
        return action('concentration', event.pid);
      case 'concsave': {
        const total = saveTotal(event);
        return action('concentration', event.pid, undefined, { value: String(total), tone: total >= event.dc ? 'success' : 'failure' });
      }
      case 'deathsave':
        return action('death', event.pid, undefined, { value: String(event.die), tone: event.die >= 10 ? 'success' : 'failure' });
      case 'chase':
      case 'chaseround':
      case 'chaseoff':
      case 'pursuit':
      case 'place':
        return action('chase');
      case 'run':
        return action('chase', event.runs[0].pid);
      case 'slip':
        return action('chase', event.rolls[0].pid, undefined, { value: String(saveTotal(event.rolls[0])), tone: 'neutral' });
      case 'slipped':
        return action('chase', event.results[0].pid);
      case 'grab':
        return action('grab', event.pid, event.target);
      case 'break':
        return action('grab', event.pid, event.by, { value: String(saveTotal(event)), tone: 'neutral' });
      case 'letgo':
        return action('grab', event.by, event.target);
      case 'factions':
      case 'relate':
        return action('faction');
      case 'move':
        return action('chase', event.pid, undefined, { value: String(event.dice[0] + event.mod), tone: 'neutral' });
      default:
        return action('info');
    }
  }

  function line(event: PublicEvent, seq: number): string | null {
    switch (event.t) {
      case 'start':
        return formatMessage(t.start, { title: event.title });
      case 'join': {
        const shown = event.combatants.filter((item) => !item.hidden || unknown);
        return shown.length > 0 ? formatMessage(t.join, { names: shown.map((item) => name(item.pid)).join(', ') }) : null;
      }
      case 'unveil':
        return formatMessage(t.unveil, { name: event.name });
      case 'leave':
        return formatMessage(t.leave, { name: name(event.pid) });
      case 'init':
        return formatMessage(t.init, { name: name(event.pid), value: event.value });
      case 'inits': {
        const shown = event.rolls.filter((roll) => !concealed.has(roll.pid));
        return shown.length > 0 ? formatMessage(t.inits, { list: shown.map((roll) => `${name(roll.pid)} ${roll.value}`).join(', ') }) : null;
      }
      case 'order':
        return t.order;
      case 'turn':
        return formatMessage(t.turnOnly, { name: name(event.pid) });
      case 'health':
        return formatMessage(t.health, { name: name(event.pid), state: health[event.state] ?? event.state });
      case 'reveal':
        return formatMessage(t.reveal, { name: name(event.pid), ac: event.ac, hp: event.hp, hpMax: event.hpMax });
      case 'hide':
        return formatMessage(t.hide, { name: name(event.pid) });
      case 'pchp':
        return formatMessage(event.change === 'damage' ? t.pcDamage : event.change === 'heal' ? t.pcHeal : event.change === 'revive' ? t.pcRevive : t.pcTemp, { name: name(event.pid), amount: event.amount });
      case 'pcset':
        return formatMessage(t.pcSet, { name: name(event.pid), amount: event.hp });
      case 'pcundo': {
        const effect = derived.pcEffects.find((item) => item.seq === event.event && !item.attack);
        return effect ? formatMessage(t.pcUndo, { name: name(effect.pid) }) : null;
      }
      case 'attack': {
        const record = attacks.get(seq);
        return record ? formatMessage(record.critical ? t.attackCritical : t.attack, { attacker: name(event.pid), target: name(event.target), attack: event.name, total: record.total }) : null;
      }
      case 'saveact':
        return formatMessage(t.saveAction, { actor: name(event.pid), action: event.name, targets: event.targets.map(name).join(', '), ability: abilities[event.ability] ?? event.ability });
      case 'save': {
        const total = (event.mode === 'advantage' ? Math.max(...event.dice) : event.mode === 'disadvantage' ? Math.min(...event.dice) : event.dice[0]) + event.mod;
        return formatMessage(t.save, { name: name(event.pid), total });
      }
      case 'effect':
        return event.targets.length > 0 ? formatMessage(t.effect, { actor: name(event.pid), action: event.name, targets: event.targets.map(name).join(', ') }) : formatMessage(t.effectAlone, { actor: name(event.pid), action: event.name });
      case 'act': {
        const action = actions[event.action]?.name ?? event.action;
        return event.target ? formatMessage(t.actHelp, { name: name(event.pid), action, target: name(event.target) }) : formatMessage(t.act, { name: name(event.pid), action });
      }
      case 'roll': {
        const record = derived.rolls.find((item) => item.seq === seq);
        const values = { label: event.label, total: rolledTotal(event.roll) };
        if (event.pid !== undefined) return formatMessage(t.roll, { name: name(event.pid), ...values });
        return formatMessage(record?.byDm ? t.rollDm : t.rollSomeone, values);
      }
      case 'giveup':
        return formatMessage(event.on ? t.gaveUp : t.fightsOn, { name: name(event.pid) });
      case 'flee':
        return formatMessage(event.on ? t.flees : t.staysToFight, { name: name(event.pid) });
      case 'lobbymode':
        return t.lobbyModes[event.mode];
      case 'resolve': {
        const record = recordOf(event.attack, event.target);
        if (!record) return null;
        const outcome = outcomes[event.outcome];
        return event.outcome === 'miss' || event.outcome === 'none'
          ? formatMessage(t.resolvedNoDamage, { attacker: name(record.pid), target: name(record.target), outcome })
          : formatMessage(t.resolved, { attacker: name(record.pid), target: name(record.target), outcome, amount: event.amount });
      }
      case 'dmg': {
        const record = recordOf(event.attack, event.target);
        return record ? formatMessage(t.damageRolled, { attacker: name(record.pid), target: name(record.target), amount: rolledTotal(event.damage) }) : null;
      }
      case 'reroll': {
        const entry = recordOf(event.attack, event.target)?.rerolls?.find((item) => item.pid === event.pid);
        return entry ? formatMessage(t.reroll, { name: name(event.pid), old: entry.old, die: entry.die, kept: entry.keep === 'new' ? entry.die : entry.old }) : null;
      }
      case 'cond':
        return formatMessage(event.on ? t.conditionOn : t.conditionOff, { name: name(event.pid), condition: conditions[event.condition] ?? event.condition });
      case 'conc':
        return formatMessage(event.on ? t.concentrationOn : t.concentrationOff, { name: name(event.pid) });
      case 'concsave': {
        const total = (event.mode === 'advantage' ? Math.max(...event.dice) : event.mode === 'disadvantage' ? Math.min(...event.dice) : event.dice[0]) + event.mod;
        return formatMessage(total >= event.dc ? t.concentrationKept : t.concentrationLost, { name: name(event.pid), total, dc: event.dc });
      }
      case 'deathsave':
        return formatMessage(t.deathSave, { name: name(event.pid), die: event.die });
      case 'chase':
        return formatMessage(t.chase, { quarry: t.quarries[event.quarry], lead: event.lead });
      case 'move': {
        const total = event.dice[0] + event.mod;
        return formatMessage(t.move, { name: name(event.pid), move: t.moves[event.move], total });
      }
      case 'chaseround':
        return event.hidden ? t.chaseHidden : formatMessage(t.chaseRound, { round: event.round, lead: event.lead });
      case 'chaseoff':
        return t.chaseOff;
      case 'pursuit':
        return formatMessage(t.pursuit, { pursuers: event.pursuers.map(name).join(', '), quarry: event.quarry.map(name).join(', ') });
      case 'run':
        return derived.chaseMarks
          .flatMap((mark) => (mark.seq === seq && mark.kind === 'run' ? [formatMessage(mark.run.sprint ? t.sprints : t.runs, { name: name(mark.run.pid), distance: formatMeasure(mark.run.feet, 'foot') })] : []))
          .join(' ');
      case 'place':
        return formatMessage(t.placed, { names: event.places.map((place) => name(place.pid)).join(', ') });
      case 'slip':
        return formatMessage(t.slips, { names: event.rolls.map((roll) => name(roll.pid)).join(', ') });
      case 'slipped':
        return [[t.slipped, event.results.filter((item) => item.escaped)] as const, [t.seen, event.results.filter((item) => !item.escaped)] as const].flatMap(([text, items]) => (items.length > 0 ? [formatMessage(text, { names: items.map((item) => name(item.pid)).join(', ') })] : [])).join(' ');
      case 'grab':
        return formatMessage(event.way === 'hold' ? t.grabs : t.shoves, { name: name(event.pid), target: name(event.target) });
      case 'break':
        return formatMessage(derived.breaks.some((record) => record.seq === seq && record.success) ? t.tears : t.tearFails, { name: name(event.pid), by: name(event.by) });
      case 'letgo':
        return formatMessage(t.letsGo, { name: name(event.by), target: name(event.target) });
      case 'factions':
      case 'relate':
        return derived.factionMarks.flatMap((mark) => (mark.seq === seq ? (factionMarkText(derived, mark, t.factions) ?? []) : [])).join(' ') || null;
      case 'end':
        return t.end;
      default:
        return null;
    }
  }
}
