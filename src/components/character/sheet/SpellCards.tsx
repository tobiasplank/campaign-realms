/**
 * Spells of the sheet as rows (redesign, stage 6): picture, name, what the
 * spell does and how it is cast. A row opens the spell with everything it
 * takes to cast it (SpellCasting.tsx). One without a slot left stays in its
 * place, without color and with a lock.
 */
import Icon from '../../base/Icon';
import SrdAvatar from '../../base/SrdAvatar';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/spellbook';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import { spellAt } from '../../../lib/rules/srd521/spellFacts';
import { castableNow, usesSlots, type CastChoice, type CastingStats, type SpellbookEntry } from '../../../lib/play/spellbook';
import type { FreeCast } from '../../../lib/rules/srd521/types';
import type { PlayResource } from '../../../lib/play/state';
import { entryImage } from '../../../lib/srd/entryImage';
import { formatMessage } from '../../../lib/ui/format';
import type { RulesLabels } from '../labels';
import { SCHOOL_ICONS } from '../schoolIcons';
import SearchAlias from './SearchAlias';
import { searchId } from './searchContext';
import { areaText, effectText, extrasOf, factsOf } from './spellTexts';
import '../../../styles/sheet.css';

interface SpellRowProps {
  entry: SpellbookEntry;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  locale: string;
  characterLevel: number;
  stats: CastingStats;
  /** Every way to cast; null on sheets nobody plays here */
  choices: CastChoice[] | null;
  free: { cast: FreeCast; left: number; max: number; recharge: PlayResource['recharge'] } | null;
  itemName: (ref: string) => string;
  /** Marked by the player */
  favorite: boolean;
  /** In the group of favorites, where no heading names its level: that and the slots left */
  slotsLeft?: string;
  /** Its details stand beside the list right now */
  current: boolean;
  onDetails: () => void;
}

export function SpellRow({ entry, content, labels, dictionary, locale, characterLevel, stats, choices, free, itemName, favorite, slotsLeft, current, onDetails }: SpellRowProps) {
  const t = dictionary.spellbook;
  const spell = content.get('spell', entry.ref);
  if (!spell) return null;
  const { data } = spell;
  const facts = factsOf(content, entry.ref);
  const base = spellAt(facts, entry.level, entry.level, characterLevel);
  const hit = facts.attack ? labels.modifier(stats.attackBonus) : facts.save ? formatMessage(t.card.save, { ability: labels.abilityShort(facts.save), dc: stats.saveDc }) : null;
  const does = [hit, effectText(base, facts, dictionary, stats.modifier ?? 0), areaText(base.area, t, locale), ...extrasOf(base, t, locale).filter((text) => text !== t.card.higherText)].filter(Boolean).join(' · ');
  const spent = entry.level > 0 && !entry.bookOnly && choices !== null && !castableNow(choices) && !choices.some(({ usable }) => usable);
  const castingTime = labels.text(data.castingTime).split(',')[0];
  const how = [
    castingTime,
    labels.text(data.range),
    data.concentration ? t.card.concentration : null,
    // "Action or Ritual" says it already
    data.ritual && !castingTime.toLowerCase().includes(t.card.ritual.toLowerCase()) ? t.card.ritual : null,
    entry.always ? t.card.alwaysPrepared : null,
    free ? formatMessage(t.card.free, { left: free.left, max: free.max, rest: t.card.rests[free.recharge] }) : null,
    ...entry.sources.flatMap((source) =>
      source.item ? [source.item.atWill ? formatMessage(t.card.atWill, { item: itemName(source.ref) }) : source.item.charges > 0 ? formatMessage(t.card.charges, { item: itemName(source.ref), cost: source.item.charges }) : itemName(source.ref)] : [],
    ),
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <li data-entry={searchId.spell(entry.ref)} data-spent={spent || undefined}>
      <button type="button" className="realm-sheet-hand realm-spell-row" data-open-entry aria-haspopup="dialog" aria-current={current || undefined} onClick={onDetails}>
        <span className="realm-sheet-hand__picture" aria-hidden="true">
          <SrdAvatar kind="spell" image={entryImage(spell)} size="md" shape="square" fallback={SCHOOL_ICONS[data.school]} />
        </span>
        <span className="min-w-0">
          <span className="block font-serif text-lg leading-tight font-semibold text-heading">
            {labels.entry('spell', entry.ref)}
            {favorite && (
              <>
                {' '}
                <Icon name="star" className="realm-fav-mark inline align-[-0.125em]" size={16} />
                <span className="sr-only">{t.favoriteShort}</span>
              </>
            )}
          </span>
          {does && <span className="block text-xs leading-snug text-fg">{does}</span>}
          <span className="block text-2xs leading-snug text-fg-muted">{[slotsLeft, spent && !slotsLeft ? (usesSlots(entry) ? t.card.noCast : t.card.noCharges) : how].filter(Boolean).join(' · ')}</span>
        </span>
        {spent && <Icon name="lock" className="text-fg-muted" />}
      </button>
      <SearchAlias id={searchId.spell(entry.ref)} />
    </li>
  );
}
