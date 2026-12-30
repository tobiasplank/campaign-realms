/** Parts of a spell's details on the sheet: where it comes from and what higher slots change */
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/vocabulary';
import '../../../i18n/parts/spellbook';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import { spellAt } from '../../../lib/rules/srd521/spellFacts';
import type { CastingStats, SpellbookEntry } from '../../../lib/play/spellbook';
import { formatMessage } from '../../../lib/ui/format';
import type { RulesLabels } from '../labels';
import { areaText, effectText, extrasOf, factsOf } from './spellTexts';

/** Where a spell comes from, for its details */
export function SpellSources({ entry, stats, labels, dictionary, itemName }: { entry: SpellbookEntry; stats: readonly CastingStats[]; labels: RulesLabels; dictionary: TranslationDictionary; itemName: (ref: string) => string }) {
  const t = dictionary.spellbook.sources;
  return (
    <section className="space-y-2">
      <h4 className="text-2xs font-semibold text-fg-muted">{t.heading}</h4>
      <ul className="space-y-1 text-xs">
        {entry.sources.map((source, index) => {
          const name = source.kind === 'item' ? itemName(source.ref) : labels.entry(source.kind === 'class' ? 'class' : source.kind, source.ref);
          const own = stats.find((entry) => entry.key === source.key);
          const extra = source.item ? (source.item.atWill ? t.itemAtWill : source.item.charges > 0 ? formatMessage(t.itemCharges, { cost: source.item.charges }) : null) : null;
          return (
            <li key={`${source.key}-${source.origin}-${index}`} className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-semibold text-fg">{name}</span>
              <span className="text-fg-muted">
                {[t.kinds[source.kind], t.origins[source.origin], extra].filter(Boolean).join(' · ')}
              </span>
              {own && <span className="text-fg-faint">{formatMessage(t.stats, { dc: own.saveDc, attack: labels.modifier(own.attackBonus) })}</span>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** What each higher slot the character has changes, for the details */
export function HigherLevels({ entry, content, dictionary, locale, characterLevel, levels, abilityModifier }: { entry: SpellbookEntry; content: RulesContent; dictionary: TranslationDictionary; locale: string; characterLevel: number; levels: readonly number[]; abilityModifier: number }) {
  const t = dictionary.spellbook;
  const facts = factsOf(content, entry.ref);
  if (entry.level === 0 || !facts.upcast || facts.upcast.kind === 'text') return null;
  const rows = levels.filter((level) => level > entry.level).map((level) => {
    const at = spellAt(facts, entry.level, level, characterLevel);
    return [level, [effectText(at, facts, dictionary, abilityModifier), areaText(at.area, t, locale), ...extrasOf(at, t, locale)].filter(Boolean).join(' · ')] as const;
  });
  if (rows.length === 0) return null;
  return (
    <section className="space-y-2">
      <h4 className="text-2xs font-semibold text-fg-muted">{t.higherLevels}</h4>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
        {rows.map(([level, text]) => (
          <div key={level} className="contents">
            <dt className="text-fg-muted">{formatMessage(dictionary.rules.spellLevel, { level })}</dt>
            <dd className="font-semibold text-fg">{text}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
