/**
 * "At hand" in the Rolls tab (redesign, stage 6): weapons in hand, favorite
 * spells and healing potions in one list. A row leads to its card in the tab
 * where it is used, so attacks, slots and doses are booked in one place only.
 */
import SrdAvatar from '../../base/SrdAvatar';
import type { IconName } from '../../base/Icon';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/vocabulary';
import { atHand } from '../../../lib/play/atHand';
import { weaponAttacks } from '../../../lib/play/attacks';
import { localDice } from '../../../lib/play/dice';
import { assumedEquipped, handednessOf, healingOf, wornFromLines } from '../../../lib/play/equipment';
import { castChoices, castingStats, itemSpellGrants, spellbookEntries, statsFor, type SpellbookEntry } from '../../../lib/play/spellbook';
import { playLimits, type CharacterPlayState } from '../../../lib/play/state';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { CharacterSheet, ContentEntry } from '../../../lib/rules/srd521/types';
import { entryImage } from '../../../lib/srd/entryImage';
import type { SrdImage } from '../../../lib/srd/overrides';
import { formatMessage } from '../../../lib/ui/format';
import { spellEffectFacts } from '../../content/valueFacts';
import { spellSubtitle } from '../SpellPicture';
import type { RulesLabels } from '../labels';
import { SCHOOL_ICONS } from '../schoolIcons';
import { searchId } from './searchContext';
import type { SheetTab } from '../../../lib/characters/sheetTabs';
import '../../../styles/sheet.css';

/** Leads to an entry's card in another tab */
export type OpenEntry = (tab: SheetTab, entry: string) => void;

interface AtHandProps {
  sheet: CharacterSheet;
  content: RulesContent;
  state: CharacterPlayState;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  onOpen: OpenEntry;
}

interface Row {
  entry: string;
  tab: SheetTab;
  kind: 'item' | 'spell';
  image: SrdImage | null;
  icon: IconName;
  name: string;
  lines: string[];
}

export default function AtHand({ sheet, content, state, labels, dictionary, onOpen }: AtHandProps) {
  const t = dictionary.characters.sheet;
  const play = dictionary.characters.play;
  const rolls = dictionary.characters.rolls;
  const carried = sheet.carried ?? sheet.equipment.items;
  const itemOf = (ref: string) => content.get('item', ref);
  const grants = itemSpellGrants(carried, state.equipped, content, state.attuned ?? []);
  const found = atHand({
    equipped: state.equipped ? wornFromLines(state.equipped, carried, (sheet.itemConditions?.stages.length ?? 0) > 0) : assumedEquipped(sheet),
    attacks: weaponAttacks(sheet, content),
    favorites: state.favoriteSpells ?? [],
    spells: spellbookEntries(sheet, content, grants),
    items: carried.map(({ item, ...line }) => ({ ...line, ref: item })),
    itemOf,
  });
  const stats = found.spells.length > 0 ? castingStats(sheet, content, grants) : [];
  const limits = playLimits(sheet, content, null);
  /** What a spell does and what is left to cast it with, as far as its numbers are known */
  const spellLines = (entry: SpellbookEntry, spell: ContentEntry<'spell'>): string[] => {
    const effects = spellEffectFacts(spell, dictionary, { level: sheet.level, modifier: statsFor(entry, stats, sheet)?.modifier ?? null }).map(([term, value]) => (term === dictionary.vocabulary.values.healing ? formatMessage(t.atHandHeals, { dice: value }) : value));
    const slot = castChoices(entry, state, limits).find(({ option }) => option.kind === 'slot' || option.kind === 'pact')?.option;
    if (!slot || !('left' in slot)) return [...effects, spellSubtitle(spell, dictionary)];
    const left = slot.left === 0 ? t.atHandSlots.none : slot.left === 1 ? t.atHandSlots.one : t.atHandSlots.many;
    return [...effects, formatMessage(left, { level: slot.level, count: slot.left })];
  };
  const rows: Row[] = [
    ...found.weapons.map((attack): Row => {
      const item = itemOf(attack.ref);
      const handed = handednessOf(item);
      return {
        entry: searchId.attack(attack.ref),
        tab: 'actions',
        kind: 'item',
        image: item ? entryImage(item) : null,
        icon: item?.data.weapon?.range === 'ranged' ? 'crosshair' : 'slot-weapon',
        name: labels.entry('item', attack.ref),
        lines: [`${labels.modifier(attack.attackBonus)} · ${localDice(attack.damage, rolls)} ${dictionary.vocabulary.damageTypes[attack.damageType]}`, ...(handed ? [play.handed[handed]] : [])],
      };
    }),
    ...found.spells.flatMap((entry): Row[] => {
      const spell = content.get('spell', entry.ref);
      return spell ? [{ entry: searchId.spell(entry.ref), tab: 'spells', kind: 'spell', image: entryImage(spell), icon: SCHOOL_ICONS[spell.data.school], name: labels.entry('spell', entry.ref), lines: spellLines(entry, spell) }] : [];
    }),
    ...found.potions.map((potion): Row => {
      const item = itemOf(potion.ref);
      return {
        entry: potion.ref,
        tab: 'inventory',
        kind: 'item',
        image: item ? entryImage(item) : null,
        icon: 'flask',
        name: labels.entry('item', potion.ref),
        lines: [formatMessage(t.atHandHeals, { dice: localDice(healingOf(item) ?? '', rolls) }), formatMessage(t.atHandPieces, { count: potion.quantity })],
      };
    }),
  ];
  return (
    <section>
      <h3 className="realm-sheet-title">{t.atHand}</h3>
      {rows.length === 0 ? (
        <p className="text-xs text-fg-muted">{t.atHandEmpty}</p>
      ) : (
        <ul className="realm-surface realm-list-rule px-3 py-1">
          {rows.map((row, index) => (
            <li key={`${row.entry}.${index}`}>
              <button type="button" className="realm-sheet-hand" onClick={() => onOpen(row.tab, row.entry)}>
                <span className="realm-sheet-hand__picture" aria-hidden="true">
                  <SrdAvatar kind={row.kind} image={row.image} size="md" shape="square" fallback={row.icon} />
                </span>
                <span className="min-w-0">
                  <span className="block font-serif text-lg leading-tight font-semibold text-heading">{row.name}</span>
                  {row.lines.map((line, place) => (
                    <span key={line} className={`block leading-snug ${place === 0 ? 'text-xs text-fg' : 'text-2xs text-fg-muted'}`}>
                      {line}
                    </span>
                  ))}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
