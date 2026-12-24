/**
 * The words of the log for pursuits, grabs and holds (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 4). Pure; the entries themselves come from fightLog.ts.
 */
import type { Locale } from '../../i18n';
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../ui/format';
import { formatMeasure } from '../ui/units';
import type { LogAction } from './fightLog';
import { BESIDE_FEET } from './pursuitTrack';
import type { ChaseMark, GrabRecord, RunRecord } from './stateTypes';

export interface ChaseLogTexts {
  t: TranslationDictionary['chase']['log'];
  abilities: Record<'str' | 'dex', string>;
  lang: Locale;
  nameOf: (pid: string) => string;
}

function runLines({ t, lang }: ChaseLogTexts, { feet, sprint, push, strain }: RunRecord): string[] {
  return [
    formatMessage(sprint ? t.sprints : t.walks, { distance: formatMeasure(feet, 'foot', lang) }),
    ...(push ? [formatMessage(push.success ? t.push.success : t.push.failed, { total: push.total, dc: push.dc })] : []),
    ...(strain ? [formatMessage(strain.failed ? t.strain.failed : t.strain.made, { total: strain.total, dc: strain.dc })] : []),
  ];
}

function markLines(texts: ChaseLogTexts, mark: ChaseMark): string[] {
  const { t, lang, nameOf } = texts;
  const feet = (value: number) => formatMeasure(value, 'foot', lang);
  const names = (pids: readonly string[]) => new Intl.ListFormat(lang, { type: 'conjunction' }).format(pids.map(nameOf));
  switch (mark.kind) {
    case 'start':
      return [t.start, formatMessage(t.startWho, { pursuers: names(mark.pursuers), quarry: names(mark.quarry), distance: feet(mark.nearest) })];
    case 'run':
      return runLines(texts, mark.run);
    case 'place':
      return [
        ...(mark.feet !== 0 ? [formatMessage(mark.feet > 0 ? t.moved.forward : t.moved.back, { distance: feet(Math.abs(mark.feet)) })] : []),
        ...(mark.role ? [t.roles[mark.role]] : []),
        ...(mark.fate ? [t.placed[mark.fate]] : []),
      ];
    case 'slip':
      return [formatMessage(t.slip[mark.mode], { total: mark.total })];
    case 'seen':
      return [t.seen];
    case 'back':
      return [t.back];
    case 'fate':
      return [t.fates[mark.fate]];
    case 'end': {
      const quarry = mark.runners.filter((runner) => runner.side === 'quarry');
      const having = (fate: 'escaped' | 'caught' | null) => quarry.filter((runner) => (runner.fate === 'escaped' || runner.fate === 'caught' ? runner.fate : null) === fate).map((runner) => runner.pid);
      return [
        formatMessage(new Intl.PluralRules(lang).select(mark.rounds) === 'one' ? t.end.one : t.end.other, { count: mark.rounds }),
        ...(['escaped', 'caught', null] as const).flatMap((fate) => {
          const pids = having(fate);
          return pids.length > 0 ? [formatMessage(t.endFates[fate ?? 'open'], { names: names(pids) })] : [];
        }),
        ...(mark.fights ? [formatMessage(t.endFights, { names: names(mark.fights) })] : []),
      ];
    }
  }
}

function grabLines({ t, abilities, lang, nameOf }: ChaseLogTexts, { target, way, dc, save, outcome }: GrabRecord): string[] {
  const first = formatMessage(t.grab[way], { target: nameOf(target) });
  if (outcome === 'void') return [first, t.void];
  if (!save || outcome === 'pending') return [first, t.saveOpen];
  return [first, formatMessage(t.results[outcome][way], { target: nameOf(target), ability: abilities[save.ability], total: save.total, dc, distance: formatMeasure(BESIDE_FEET, 'foot', lang) })];
}

/** The lines of an entry about a pursuit, a grab or tearing loose; none for every other */
export function chaseLogLines(action: Pick<LogAction, 'chase' | 'grab' | 'tear'>, texts: ChaseLogTexts): string[] {
  if (action.chase) return markLines(texts, action.chase);
  if (action.grab) return grabLines(texts, action.grab);
  if (!action.tear) return [];
  const { by, total, dc, success } = action.tear;
  return [formatMessage(success ? texts.t.tear.success : texts.t.tear.failed, { name: texts.nameOf(by), total, dc })];
}
