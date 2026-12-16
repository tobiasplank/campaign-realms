/**
 * One line per public encounter event for the cockpit's "Encounter" tab
 * (phase P5d). Only events that took effect are described; names come from
 * the join events.
 */
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../ui/format';
import { rolledTotal, type EncounterEvent, type PublicEvent } from './events';
import { deriveState, type Authority } from './state';

export interface EventLine {
  seq: number;
  createdAt: string;
  text: string;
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
): EventLine[] {
  const derived = deriveState(events, authority);
  const accepted = new Set(derived.accepted);
  const attacks = new Map(derived.attacks.map((record) => [record.seq, record]));
  const recordOf = (seq: number, target?: string) => derived.attacks.find((record) => record.seq === seq && (target === undefined || record.target === target));
  const names = new Map<string, string>();
  for (const entry of events) if (entry.scope === 'all' && entry.event.t === 'join') for (const item of entry.event.combatants) names.set(item.pid, item.name);
  const name = (pid: string) => names.get(pid) || t.someone;
  // Opponents hidden until their first turn (G7) stay out of the lines until they are unveiled
  const concealed = new Set<string>();
  const lines: EventLine[] = [];
  for (const entry of [...events].sort((a, b) => a.seq - b.seq)) {
    if (entry.scope !== 'all' || !accepted.has(entry.seq)) continue;
    const event = entry.event as PublicEvent;
    if (event.t === 'join') for (const item of event.combatants) if (item.hidden) concealed.add(item.pid);
    if (event.t === 'unveil') {
      concealed.delete(event.pid);
      names.set(event.pid, event.name);
    }
    const text = 'pid' in event && event.pid !== undefined && concealed.has(event.pid) ? null : line(event, entry.seq);
    if (text) lines.push({ seq: entry.seq, createdAt: entry.createdAt, text });
  }
  return lines;

  function line(event: PublicEvent, seq: number): string | null {
    switch (event.t) {
      case 'start':
        return formatMessage(t.start, { title: event.title });
      case 'join': {
        const shown = event.combatants.filter((item) => !item.hidden);
        return shown.length > 0 ? formatMessage(t.join, { names: shown.map((item) => item.name).join(', ') }) : null;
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
        return formatMessage(t.turn, { round: event.round, name: name(event.pid) });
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
      case 'end':
        return t.end;
      default:
        return null;
    }
  }
}
