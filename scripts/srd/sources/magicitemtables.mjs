// @ts-check
/**
 * Tables inside the magic item texts (plan
 * documentation/20261217_plan_srd_magic_items.md, M1). Keys are
 * "<heading>#<n>": the n-th table block the PDF places under that heading,
 * in the PDF's language. Blocks without an entry get the configuration
 * read from their layout (`autoTableConfig`); the build fails when that
 * doesn't parse, so every table either parses or is configured here.
 *
 * - `table`: column starts and header lines, as in scripts/srd/lib/tables.mjs.
 * - `with`: further blocks of the same table (the PDF splits some tables
 *   into blocks per text column); those blocks are listed as `null`.
 * - `to`: the heading the table belongs to, when the PDF places it under
 *   the next entry.
 * - `footer`: the last visual lines are a note below the table.
 * - `null`: the block is part of another table.
 * Consecutive tables of one entry with the same header become one table,
 * and tables printed as two equal halves side by side are stacked.
 */

/** @typedef {import('../lib/tables.mjs').TableConfig} TableConfig */
/**
 * @typedef {{ table?: TableConfig, with?: string[], to?: string, footer?: number } | null} MagicTableConfig
 */

/** @type {Record<'en'|'de', Record<string, MagicTableConfig>>} */
export const MAGIC_ITEM_TABLES = {
  en: {
    'Apparatus of the Crab#0': {
      table: {
        columns: [101, 147, 481],
        title: true,
        split: {
          'Legs extend, allowing the apparatus to walk and swim. Legs retract, reducing the apparatus’s Speed and Swim': [
            'Legs extend, allowing the apparatus to walk and swim.',
            'Legs retract, reducing the apparatus’s Speed and Swim',
          ],
        },
      },
      with: ['Apparatus of the Crab#1', 'Apparatus of the Crab#2', 'Armor of Resistance#1', 'Armor of Resistance#2', 'Armor of Resistance#3', 'Armor of Resistance#4'],
    },
    'Apparatus of the Crab#1': null,
    'Apparatus of the Crab#2': null,
    'Armor of Resistance#1': null,
    'Armor of Resistance#2': null,
    'Armor of Resistance#3': null,
    'Armor of Resistance#4': null,
    'Ammunition of Slaying#0': { table: { columns: [102, 150, 273, 320] } },
    'Amulet of the Planes#0': { table: { columns: [478, 527] } },
    'Belt of Giant Strength#0': { table: { columns: [476, 681, 723] } },
    'Candle of Invocation#0': { table: { columns: [102, 150, 273, 320] } },
    'Carpet of Flying#0': { table: { columns: [105, 164, 251, 346] } },
    'Cube of Force#0': { table: { columns: [476, 709], title: true } },
    'Deck of Illusions#1': { table: { columns: [106, 160] }, footer: 2 },
    'Hat of Many Spells#0': { table: { columns: [100, 152] } },
    'Hat of Many Spells#1': { table: { columns: [476, 528] } },
    'Horn of Valhalla#0': { table: { columns: [478, 534, 627, 687] } },
    'Manual of Golems#0': { table: { columns: [103, 152, 252, 338] } },
    'Mysterious Deck#0': { table: { columns: [120, 225, 341], title: true, header: 3 } },
    'Mysterious Deck#1': { table: { columns: [496, 601, 717], header: 3 } },
    'Potion of Giant Strength#0': { table: { columns: [476, 694, 732] } },
    'Potions of Healing#0': { table: { columns: [100, 236, 338] } },
    'Ring of Elemental Command#0': { table: { columns: [100, 166] } },
    'Robe of Useful Items#1': { table: { columns: [102, 152] } },
    'Spell Scroll#0': { table: { columns: [101, 178, 272, 344], split: { 'Spell Level Rarity': ['Spell Level', 'Rarity'] } } },
    'Spell Scroll#1': { table: { columns: [476, 554, 647, 720], split: { 'Spell Level Rarity': ['Spell Level', 'Rarity'] } } },
    'Staff of Healing#0': { table: { columns: [476, 610] } },
    'Staff of Swarming Insects#0': { table: { columns: [476, 592], header: 2 } },
    'Wand of Binding#0': { table: { columns: [476, 601], header: 2 } },
    'Wand of Wonder#0': { table: { columns: [103, 152], title: true, split: { '1d100 Effect': ['1d100', 'Effect'] } } },
    'Wand of Wonder#1': { table: { columns: [478, 528], split: { '1d100 Effect': ['1d100', 'Effect'] } } },
  },
  de: {
    'Amulett der Ebenen#0': {
      table: { columns: [100, 147, 481], title: true },
      with: ['Amulett der Ebenen#1', 'Amulett der Gesundheit#0', 'Amulett der Gesundheit#1'],
      to: 'Apparat der Krabbe',
    },
    'Amulett der Ebenen#1': null,
    'Amulett der Ebenen#2': { table: { columns: [474, 527] } },
    'Fliegender Teppich#0': { table: { columns: [102, 163, 264, 330], header: 2 } },
    'Geschoss des Tötens#0': { table: { columns: [99, 152, 283, 336] } },
    'Gürtel der Riesenstärke#0': { table: { columns: [476, 688, 731] } },
    'Handbuch der Golems#0': { table: { columns: [478, 528, 627, 710], split: { '1W20 Golem': ['1W20', 'Golem'] } } },
    'Heiltränke#0': { table: { columns: [476, 655, 725], header: 2, split: { 'haltene TP Seltenheit': ['haltene TP', 'Seltenheit'] } } },
    'Hut der Vielen Zauber#0': { table: { columns: [475, 528], split: { '1W100 Effekt': ['1W100', 'Effekt'] } } },
    'Hut der Vielen Zauber#1': { table: { columns: [99, 152], split: { '1W100 Effekt': ['1W100', 'Effekt'] } } },
    'Karten der Illusionen#0': { footer: 2 },
    'Mysteriöse Karten#0': { table: { columns: [489, 596, 716], title: true, header: 3 } },
    'Ring der Elementar-Herrschaft#0': { table: { columns: [476, 536] } },
    'Stab der Heilung#0': { table: { columns: [476, 634] } },
    'Trank der Riesenstärke#0': { table: { columns: [100, 306, 345] } },
    'Trickbeutel#0': {
      table: {
        columns: [104, 148, 277, 321],
        title: true,
        split: { 'Rostfarbener Trickbeutel': ['Rostfarbener', 'Trickbeutel'], 'Beigefarbener Trickbeutel': ['Beigefarbener', 'Trickbeutel'] },
      },
    },
    'Zauberschriftrolle#0': {
      table: {
        columns: [478, 563, 669, 747],
        header: 2,
        split: { 'Zaubergrad Seltenheit': ['Zaubergrad', 'Seltenheit'], 'Zaubertrick Gewöhnlich': ['Zaubertrick', 'Gewöhnlich'] },
      },
    },
    'Zauberstab des Wunders#0': { table: { columns: [472, 523], title: true, split: { '1W100 Effekt': ['1W100', 'Effekt'] } } },
    'Zauberstab des Wunders#1': { table: { columns: [97, 147], split: { '1W100 Effekt': ['1W100', 'Effekt'] } } },
    'Zauberstab des Wunders#2': { table: { columns: [472, 523], split: { '1W100 Effekt': ['1W100', 'Effekt'] } } },
    'Amulett der Gesundheit#0': null,
    'Amulett der Gesundheit#1': null,
  },
};
