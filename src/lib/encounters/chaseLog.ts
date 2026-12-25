/**
 * The words of the log for pursuits, grabs and holds (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 4). Pure; the entries themselves come from fightLog.ts.
 */
import type { Locale } from '../../i18n';
import type { TranslationDictionary } from '../../i18n/en';
import type { Say } from '../ui/address';
import type { Ability } from '../srd/schema';
import type { Skill } from '../srd/vocabulary';
import { localDice } from '../play/dice';
import { formatMessage } from '../ui/format';
import { formatMeasure } from '../ui/units';
import type { Complication, Way } from './complicationEvents';
import type { LogAction } from './fightLog';
import { BESIDE_FEET } from './pursuitTrack';
import type { ChaseMark, GrabRecord, RunRecord } from './stateTypes';

export interface ChaseLogTexts {
  t: TranslationDictionary['chase']['log'];
  abilities: Record<Ability, string>;
  skills: Record<Skill, string>;
  /** Words of what stood in the way; only where such entries show */
  entryText?: (entry: Complication) => string;
  lang: Locale;
  /** Words a line for the reader: a line about the own character is a whole sentence, every other stands under its actor's name */
  say: Say;
}

/** "Acrobatics", "Dexterity saving throw" */
export const wayName = (way: Way, { t, abilities, skills }: Pick<ChaseLogTexts, 't' | 'abilities' | 'skills'>): string => ('skill' in way ? skills[way.skill] : formatMessage(t.saveOf, { ability: abilities[way.save] }));

/** "1d4 damage" in the reader's notation */
export const damageText = (damage: string, dictionary: Pick<TranslationDictionary, 'chase' | 'characters'>): string => formatMessage(dictionary.chase.scene.damage, { dice: localDice(damage, dictionary.characters.rolls) });

function runLines(texts: ChaseLogTexts, { pid, feet, sprint, push, strain, past, lost }: RunRecord): string[] {
  const { t, lang, say } = texts;
  return [
    say(sprint ? t.sprints : t.walks, { name: pid }, { distance: formatMeasure(feet, 'foot', lang) }),
    ...(push ? [formatMessage(push.success ? t.push.success : t.push.failed, { total: push.total, dc: push.dc })] : []),
    ...past.flatMap(({ way, total, success, harm }) => [
      formatMessage(success ? t.past.success : t.past.failed, { check: wayName(way, texts), total, dc: way.dc }),
      ...(harm ? [formatMessage(t.past.harm, { amount: harm })] : []),
    ]),
    ...(lost > 0 ? [formatMessage(t.past.lost, { distance: formatMeasure(lost, 'foot', lang) })] : []),
    ...(strain ? [formatMessage(strain.failed ? t.strain.failed : t.strain.made, { total: strain.total, dc: strain.dc })] : []),
  ];
}

function markLines(texts: ChaseLogTexts, mark: ChaseMark): string[] {
  const { t, lang, say } = texts;
  const feet = (value: number) => formatMeasure(value, 'foot', lang);
  switch (mark.kind) {
    case 'start':
      return [t.start, say(t.startWho, { pursuers: mark.pursuers, quarry: mark.quarry }, { distance: feet(mark.nearest) })];
    case 'run':
      return runLines(texts, mark.run);
    case 'place':
      return [
        ...(mark.feet !== 0 ? [say(mark.feet > 0 ? t.moved.forward : t.moved.back, { name: mark.pid }, { distance: feet(Math.abs(mark.feet)) })] : []),
        ...(mark.role ? [say(t.roles[mark.role], { name: mark.pid })] : []),
        ...(mark.fate ? [say(t.placed[mark.fate], { name: mark.pid })] : []),
      ];
    case 'slip':
      return [say(t.slip[mark.mode], { name: mark.pid }, { total: mark.total })];
    case 'seen':
      return [say(t.seen, { name: mark.pid })];
    case 'back':
      return [say(t.back, { name: mark.pid })];
    case 'complication':
      return [mark.entry ? formatMessage(t.complication.shown, { round: mark.round, text: texts.entryText?.(mark.entry) ?? mark.entry.text ?? '' }) : formatMessage(t.complication.free, { round: mark.round })];
    case 'obstruct':
      return [say(t.obstruct, { name: mark.pid })];
    case 'fate':
      return [say(t.fates[mark.fate], { name: mark.pid })];
    case 'end': {
      const quarry = mark.runners.filter((runner) => runner.side === 'quarry');
      const having = (fate: 'escaped' | 'caught' | null) => quarry.filter((runner) => (runner.fate === 'escaped' || runner.fate === 'caught' ? runner.fate : null) === fate).map((runner) => runner.pid);
      return [
        formatMessage(new Intl.PluralRules(lang).select(mark.rounds) === 'one' ? t.end.one : t.end.other, { count: mark.rounds }),
        ...(['escaped', 'caught', null] as const).flatMap((fate) => {
          const pids = having(fate);
          return pids.length > 0 ? [say(t.endFates[fate ?? 'open'], { names: pids })] : [];
        }),
        ...(mark.fights ? [say(t.endFights, { names: mark.fights })] : []),
      ];
    }
  }
}

function grabLines({ t, abilities, lang, say }: ChaseLogTexts, { pid, target, way, dc, save, outcome }: GrabRecord): string[] {
  const first = say(t.grab[way], { name: pid, target });
  if (outcome === 'void') return [first, t.void];
  if (!save || outcome === 'pending') return [first, t.saveOpen];
  return [first, say(t.results[outcome][way], { target }, { ability: abilities[save.ability], total: save.total, dc, distance: formatMeasure(BESIDE_FEET, 'foot', lang) })];
}

/** The lines of an entry about a pursuit, a grab or tearing loose; none for every other */
export function chaseLogLines(action: Pick<LogAction, 'chase' | 'grab' | 'tear'>, texts: ChaseLogTexts): string[] {
  if (action.chase) return markLines(texts, action.chase);
  if (action.grab) return grabLines(texts, action.grab);
  if (!action.tear) return [];
  const { pid, by, total, dc, success } = action.tear;
  return [texts.say(success ? texts.t.tear.success : texts.t.tear.failed, { name: pid, by }, { total, dc })];
}
