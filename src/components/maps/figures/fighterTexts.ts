/** What a figure says of its fight in words (plan 20261227_plan_map_figures.md, section 4): for the window at it and for screen readers */
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/encounters';
import '../../../i18n/parts/mapFigures';
import '../../../i18n/parts/vocabulary';
import type { Fighter } from '../../../lib/maps/figures/fight';
import { formatMessage } from '../../../lib/ui/format';

/** Hit points, or the word that stands for them; null while nobody knows them */
export function healthText(lang: Locale, { ring, health, dead, dying }: Fighter): string | null {
  const { mapFigures: { fight: t }, encounters } = getTranslations(lang);
  if (dead) return t.dead;
  if (dying) return t.dying;
  if (ring && 'hp' in ring) return formatMessage(t.hpValue, { hp: ring.hp, hpMax: ring.hpMax }) + (ring.temp > 0 ? ` ${formatMessage(t.hpTemp, { temp: ring.temp })}` : '');
  return health && encounters.run.health[health];
}

/** Conditions by their names, then what else holds */
export function stateTexts(lang: Locale, { conditions, concentrating }: Fighter): string[] {
  const { mapFigures: { fight: t }, vocabulary } = getTranslations(lang);
  return [...conditions.map((condition) => vocabulary.conditions[condition]), ...(concentrating ? [t.concentrating] : [])];
}

export function turnText(lang: Locale, { turn, away }: Fighter): string | null {
  const { fight: t } = getTranslations(lang).mapFigures;
  return away ? t.away : turn === 'now' ? t.now : turn === 'next' ? t.next : null;
}
