// @ts-check
/**
 * Items of SRD 5.2.1, chapter "Equipment": weapons, armor, tools and
 * adventuring gear. Mechanics are transcribed from the tables (pages 90 to 95
 * EN, 101 to 113 DE); descriptions are extracted from the PDFs by build.mjs
 * using `heading` (the h5 heading text in each language, without the price).
 *
 * Variant tables (gaming sets, musical instruments, focuses, holy symbols,
 * ammunition) become one item per variant with a `groups` entry, so starting
 * equipment and proficiencies can name either a single item or a group.
 */
import { cp, gp, slugify, sp, t } from './common.mjs';

/** @typedef {import('./common.mjs').Text} Text */
/**
 * @typedef {object} ItemSource
 * @property {string} slug
 * @property {'weapon'|'armor'|'tool'|'gear'} category
 * @property {Text} name
 * @property {Text} [heading]       h5 heading prefix holding the description
 * @property {'body'|'tool'} [descriptionStyle]
 * @property {Record<string, unknown>} data
 */

const DAMAGE = { Bludgeoning: 'bludgeoning', Piercing: 'piercing', Slashing: 'slashing' };
const LANCE_NOTE = t('Two-Handed unless mounted', 'Zweihändig, sofern nicht beritten');

/**
 * Weapons table: name EN, name DE, damage, properties, mastery, weight (lb), cost.
 * Properties: comma list; `thrown 20/60`, `ammunition 80/320 arrows`, `versatile 1d8`.
 * @type {[string, string, string, string, string, number, number][]}
 */
const WEAPONS = [
  // Simple Melee Weapons
  ['Club', 'Knüppel', '1d4 Bludgeoning', 'light', 'slow', 2, sp(1)],
  ['Dagger', 'Dolch', '1d4 Piercing', 'finesse, light, thrown 20/60', 'nick', 1, gp(2)],
  ['Greatclub', 'Zweihandknüppel', '1d8 Bludgeoning', 'two-handed', 'push', 10, sp(2)],
  ['Handaxe', 'Beil', '1d6 Slashing', 'light, thrown 20/60', 'vex', 2, gp(5)],
  ['Javelin', 'Wurfspeer', '1d6 Piercing', 'thrown 30/120', 'slow', 2, sp(5)],
  ['Light Hammer', 'Leichter Hammer', '1d4 Bludgeoning', 'light, thrown 20/60', 'nick', 2, gp(2)],
  ['Mace', 'Streitkolben', '1d6 Bludgeoning', '', 'sap', 4, gp(5)],
  ['Quarterstaff', 'Kampfstab', '1d6 Bludgeoning', 'versatile 1d8', 'topple', 4, sp(2)],
  ['Sickle', 'Sichel', '1d4 Slashing', 'light', 'nick', 2, gp(1)],
  ['Spear', 'Speer', '1d6 Piercing', 'thrown 20/60, versatile 1d8', 'sap', 3, gp(1)],
  // Simple Ranged Weapons
  ['Dart', 'Wurfpfeil', '1d4 Piercing', 'finesse, thrown 20/60', 'vex', 0.25, cp(5)],
  ['Light Crossbow', 'Leichte Armbrust', '1d8 Piercing', 'ammunition 80/320 bolts, loading, two-handed', 'slow', 5, gp(25)],
  ['Shortbow', 'Kurzbogen', '1d6 Piercing', 'ammunition 80/320 arrows, two-handed', 'vex', 2, gp(25)],
  ['Sling', 'Schleuder', '1d4 Bludgeoning', 'ammunition 30/120 sling-bullets', 'slow', 0, sp(1)],
  // Martial Melee Weapons
  ['Battleaxe', 'Streitaxt', '1d8 Slashing', 'versatile 1d10', 'topple', 4, gp(10)],
  ['Flail', 'Flegel', '1d8 Bludgeoning', '', 'sap', 2, gp(10)],
  ['Glaive', 'Glefe', '1d10 Slashing', 'heavy, reach, two-handed', 'graze', 6, gp(20)],
  ['Greataxe', 'Zweihandaxt', '1d12 Slashing', 'heavy, two-handed', 'cleave', 7, gp(30)],
  ['Greatsword', 'Zweihandschwert', '2d6 Slashing', 'heavy, two-handed', 'graze', 6, gp(50)],
  ['Halberd', 'Hellebarde', '1d10 Slashing', 'heavy, reach, two-handed', 'cleave', 6, gp(20)],
  ['Lance', 'Lanze', '1d10 Piercing', 'heavy, reach, two-handed', 'topple', 6, gp(10)],
  ['Longsword', 'Langschwert', '1d8 Slashing', 'versatile 1d10', 'sap', 3, gp(15)],
  ['Maul', 'Zweihandhammer', '2d6 Bludgeoning', 'heavy, two-handed', 'topple', 10, gp(10)],
  ['Morningstar', 'Morgenstern', '1d8 Piercing', '', 'sap', 4, gp(15)],
  ['Pike', 'Pike', '1d10 Piercing', 'heavy, reach, two-handed', 'push', 18, gp(5)],
  ['Rapier', 'Rapier', '1d8 Piercing', 'finesse', 'vex', 2, gp(25)],
  ['Scimitar', 'Krummsäbel', '1d6 Slashing', 'finesse, light', 'nick', 3, gp(25)],
  ['Shortsword', 'Kurzschwert', '1d6 Piercing', 'finesse, light', 'vex', 2, gp(10)],
  ['Trident', 'Dreizack', '1d8 Piercing', 'thrown 20/60, versatile 1d10', 'topple', 4, gp(5)],
  ['Warhammer', 'Kriegshammer', '1d8 Bludgeoning', 'versatile 1d10', 'push', 5, gp(15)],
  ['War Pick', 'Kriegspicke', '1d8 Piercing', 'versatile 1d10', 'sap', 2, gp(5)],
  ['Whip', 'Peitsche', '1d4 Slashing', 'finesse, reach', 'slow', 3, gp(2)],
  // Martial Ranged Weapons
  ['Blowgun', 'Blasrohr', '1 Piercing', 'ammunition 25/100 needles, loading', 'vex', 1, gp(10)],
  ['Hand Crossbow', 'Handarmbrust', '1d6 Piercing', 'ammunition 30/120 bolts, light, loading', 'vex', 3, gp(75)],
  ['Heavy Crossbow', 'Schwere Armbrust', '1d10 Piercing', 'ammunition 100/400 bolts, heavy, loading, two-handed', 'push', 18, gp(50)],
  ['Longbow', 'Langbogen', '1d8 Piercing', 'ammunition 150/600 arrows, heavy, two-handed', 'slow', 2, gp(50)],
  ['Musket', 'Muskete', '1d12 Piercing', 'ammunition 40/120 firearm-bullets, loading, two-handed', 'slow', 10, gp(500)],
  ['Pistol', 'Pistole', '1d10 Piercing', 'ammunition 30/90 firearm-bullets, loading', 'vex', 3, gp(250)],
];

/** Index ranges of the weapon groups in WEAPONS */
const WEAPON_GROUPS = [
  { from: 0, to: 10, category: 'simple', range: 'melee' },
  { from: 10, to: 14, category: 'simple', range: 'ranged' },
  { from: 14, to: 32, category: 'martial', range: 'melee' },
  { from: 32, to: 38, category: 'martial', range: 'ranged' },
];

/** @returns {ItemSource[]} */
function weapons() {
  return WEAPONS.map(([en, de, damage, propertyText, mastery, weight, cost], index) => {
    const group = WEAPON_GROUPS.find((g) => index >= g.from && index < g.to);
    if (!group) throw new Error(`weapon without group: ${en}`);
    const [dice, type] = damage.split(' ');
    /** @type {string[]} */
    const properties = [];
    /** @type {Record<string, unknown>} */
    const weapon = {
      category: group.category,
      range: group.range,
      damage: { dice, type: DAMAGE[/** @type {keyof typeof DAMAGE} */ (type)] },
      properties,
      mastery,
    };
    for (const part of propertyText.split(',').map((p) => p.trim()).filter(Boolean)) {
      const [property, ...args] = part.split(' ');
      properties.push(property);
      if (property === 'thrown' || property === 'ammunition') weapon.distance = args[0].split('/').map(Number);
      if (property === 'ammunition') weapon.ammunition = args[1];
      if (property === 'versatile') weapon.versatileDice = args[0];
    }
    properties.sort();
    if (en === 'Lance') weapon.note = LANCE_NOTE;
    const groups = [group.category === 'simple' ? 'simple-weapon' : 'martial-weapon'];
    return { slug: slugify(en), category: 'weapon', name: t(en, de), data: { cost, ...(weight ? { weight } : {}), groups, weapon } };
  });
}

/**
 * Armor table: name EN, name DE, training, base AC, dexterity, strength, stealth disadvantage, weight, cost
 * @type {[string, string, string, number, string, number, boolean, number, number][]}
 */
const ARMOR = [
  ['Padded Armor', 'Gepolsterte Rüstung', 'light', 11, 'full', 0, true, 8, gp(5)],
  ['Leather Armor', 'Lederrüstung', 'light', 11, 'full', 0, false, 10, gp(10)],
  ['Studded Leather Armor', 'Beschlagene Lederrüstung', 'light', 12, 'full', 0, false, 13, gp(45)],
  ['Hide Armor', 'Fellrüstung', 'medium', 12, 'max2', 0, false, 12, gp(10)],
  ['Chain Shirt', 'Kettenhemd', 'medium', 13, 'max2', 0, false, 20, gp(50)],
  ['Scale Mail', 'Schuppenpanzer', 'medium', 14, 'max2', 0, true, 45, gp(50)],
  ['Breastplate', 'Brustplatte', 'medium', 14, 'max2', 0, false, 20, gp(400)],
  ['Half Plate Armor', 'Plattenpanzer', 'medium', 15, 'max2', 0, true, 40, gp(750)],
  ['Ring Mail', 'Ringpanzer', 'heavy', 14, 'none', 0, true, 40, gp(30)],
  ['Chain Mail', 'Kettenpanzer', 'heavy', 16, 'none', 13, true, 55, gp(75)],
  ['Splint Armor', 'Schienenpanzer', 'heavy', 17, 'none', 15, true, 60, gp(200)],
  ['Plate Armor', 'Ritterrüstung', 'heavy', 18, 'none', 15, true, 65, gp(1500)],
  ['Shield', 'Schild', 'shield', 2, 'none', 0, false, 6, gp(10)],
];

/** @returns {ItemSource[]} */
function armor() {
  return ARMOR.map(([en, de, training, baseArmorClass, dexterity, strength, stealthDisadvantage, weight, cost]) => ({
    slug: slugify(en),
    category: 'armor',
    name: t(en, de),
    data: {
      cost,
      weight,
      armor: { training, baseArmorClass, dexterity, ...(strength ? { strength } : {}), stealthDisadvantage },
    },
  }));
}

/**
 * Tools: name EN, name DE, ability, weight, cost, group
 * @type {[string, string, string, number, number, string | null][]}
 */
const TOOLS = [
  ['Alchemist’s Supplies', 'Alchemistenausrüstung', 'int', 8, gp(50), 'artisan-tools'],
  ['Brewer’s Supplies', 'Brauereizubehör', 'int', 9, gp(20), 'artisan-tools'],
  ['Calligrapher’s Supplies', 'Kalligrafiewerkzeug', 'dex', 5, gp(10), 'artisan-tools'],
  ['Carpenter’s Tools', 'Schreinerwerkzeug', 'str', 6, gp(8), 'artisan-tools'],
  ['Cartographer’s Tools', 'Kartografenwerkzeug', 'wis', 6, gp(15), 'artisan-tools'],
  ['Cobbler’s Tools', 'Schusterwerkzeug', 'dex', 5, gp(5), 'artisan-tools'],
  ['Cook’s Utensils', 'Kochutensilien', 'wis', 8, gp(1), 'artisan-tools'],
  ['Glassblower’s Tools', 'Glasbläserwerkzeug', 'int', 5, gp(30), 'artisan-tools'],
  ['Jeweler’s Tools', 'Juwelierwerkzeug', 'int', 2, gp(25), 'artisan-tools'],
  ['Leatherworker’s Tools', 'Ledererwerkzeug', 'dex', 5, gp(5), 'artisan-tools'],
  ['Mason’s Tools', 'Maurerwerkzeug', 'str', 8, gp(10), 'artisan-tools'],
  ['Painter’s Supplies', 'Malutensilien', 'wis', 5, gp(10), 'artisan-tools'],
  ['Potter’s Tools', 'Töpferwerkzeug', 'int', 3, gp(10), 'artisan-tools'],
  ['Smith’s Tools', 'Schmiedewerkzeug', 'str', 8, gp(20), 'artisan-tools'],
  ['Tinker’s Tools', 'Tüftlerwerkzeug', 'dex', 10, gp(50), 'artisan-tools'],
  ['Weaver’s Tools', 'Weberwerkzeug', 'dex', 5, gp(1), 'artisan-tools'],
  ['Woodcarver’s Tools', 'Holzschnitzwerkzeug', 'dex', 5, gp(1), 'artisan-tools'],
  ['Disguise Kit', 'Verkleidungsausrüstung', 'cha', 3, gp(25), null],
  ['Forgery Kit', 'Fälscherausrüstung', 'dex', 5, gp(15), null],
  ['Herbalism Kit', 'Kräuterkundeausrüstung', 'int', 3, gp(5), null],
  ['Navigator’s Tools', 'Navigationswerkzeug', 'wis', 2, gp(25), null],
  ['Poisoner’s Kit', 'Giftmischerausrüstung', 'int', 2, gp(50), null],
  ['Thieves’ Tools', 'Diebeswerkzeug', 'dex', 1, gp(25), null],
];

/** Gaming set variants: name EN, name DE, cost */
const GAMING_SETS = /** @type {const} */ ([
  ['Dice', 'Würfel', sp(1)],
  ['Dragonchess', 'Drachenschach', gp(1)],
  ['Playing Cards', 'Spielkarten', sp(5)],
  ['Three-Dragon Ante', 'Drei-Drachen-Ante', gp(1)],
]);

/** Musical instrument variants: name EN, name DE, cost, weight */
const INSTRUMENTS = /** @type {const} */ ([
  ['Bagpipes', 'Dudelsack', gp(30), 6],
  ['Drum', 'Trommel', gp(6), 3],
  ['Dulcimer', 'Hackbrett', gp(25), 10],
  ['Flute', 'Flöte', gp(2), 1],
  ['Horn', 'Horn', gp(3), 2],
  ['Lute', 'Laute', gp(35), 2],
  ['Lyre', 'Leier', gp(30), 2],
  ['Pan Flute', 'Panflöte', gp(12), 2],
  ['Shawm', 'Schalmei', gp(2), 1],
  ['Viol', 'Gambe', gp(30), 1],
]);

/** @returns {ItemSource[]} */
function tools() {
  /** @type {ItemSource[]} */
  const list = TOOLS.map(([en, de, ability, weight, cost, group]) => ({
    slug: slugify(en),
    category: 'tool',
    name: t(en, de),
    heading: t(en, de),
    descriptionStyle: 'tool',
    data: { cost, weight, ...(group ? { groups: [group] } : {}), tool: { ability } },
  }));
  for (const [en, de, cost] of GAMING_SETS) {
    list.push({
      slug: slugify(en),
      category: 'tool',
      name: t(en, de),
      heading: t('Gaming Set', 'Spielset'),
      descriptionStyle: 'tool',
      data: { cost, groups: ['gaming-set'], tool: { ability: 'wis' } },
    });
  }
  for (const [en, de, cost, weight] of INSTRUMENTS) {
    list.push({
      slug: slugify(en),
      category: 'tool',
      name: t(en, de),
      heading: t('Musical Instrument', 'Musikinstrument'),
      descriptionStyle: 'tool',
      data: { cost, weight, groups: ['musical-instrument'], tool: { ability: 'cha' } },
    });
  }
  return list;
}

/**
 * Adventuring gear: name EN, name DE, weight (lb), cost. `heading` defaults to the name.
 * @type {[string, string, number, number][]}
 */
const GEAR = [
  ['Acid', 'Säure', 1, gp(25)],
  ['Alchemist’s Fire', 'Alchemistenfeuer', 1, gp(50)],
  ['Antitoxin', 'Gegengift', 0, gp(50)],
  ['Backpack', 'Rucksack', 5, gp(2)],
  ['Ball Bearings', 'Metallkügelchen', 2, gp(1)],
  ['Barrel', 'Fass', 70, gp(2)],
  ['Basket', 'Korb', 2, sp(4)],
  ['Bedroll', 'Schlafsack', 7, gp(1)],
  ['Bell', 'Glocke', 0, gp(1)],
  ['Blanket', 'Decke', 3, sp(5)],
  ['Block and Tackle', 'Flaschenzug', 5, gp(1)],
  ['Book', 'Buch', 5, gp(25)],
  ['Bottle, Glass', 'Flasche, Glas', 2, gp(2)],
  ['Bucket', 'Eimer', 2, cp(5)],
  ['Burglar’s Pack', 'Einbrecherausrüstung', 42, gp(16)],
  ['Caltrops', 'Krähenfüße', 2, gp(1)],
  ['Candle', 'Kerze', 0, cp(1)],
  ['Case, Crossbow Bolt', 'Behälter, Armbrustbolzen', 1, gp(1)],
  ['Case, Map or Scroll', 'Behälter, Karten oder Schriftrollen', 1, gp(1)],
  ['Chain', 'Kette', 10, gp(5)],
  ['Chest', 'Truhe', 25, gp(5)],
  ['Climber’s Kit', 'Kletterausrüstung', 12, gp(25)],
  ['Clothes, Fine', 'Kleidung, fein', 6, gp(15)],
  ['Clothes, Traveler’s', 'Kleidung, Reise', 4, gp(2)],
  ['Component Pouch', 'Materialkomponentenbeutel', 2, gp(25)],
  ['Costume', 'Kostüm', 4, gp(5)],
  ['Crowbar', 'Brechstange', 5, gp(2)],
  ['Diplomat’s Pack', 'Diplomatenausrüstung', 39, gp(39)],
  ['Dungeoneer’s Pack', 'Gewölbeforscherausrüstung', 55, gp(12)],
  ['Entertainer’s Pack', 'Unterhaltungskünstler-Ausrüstung', 58.5, gp(40)],
  ['Explorer’s Pack', 'Entdeckerausrüstung', 55, gp(10)],
  ['Flask', 'Flasche', 1, cp(2)],
  ['Grappling Hook', 'Enterhaken', 4, gp(2)],
  ['Healer’s Kit', 'Heilerausrüstung', 3, gp(5)],
  ['Holy Water', 'Weihwasser', 1, gp(25)],
  ['Hunting Trap', 'Jagdfalle', 25, gp(5)],
  ['Ink', 'Tinte', 0, gp(10)],
  ['Ink Pen', 'Tintenfüller', 0, cp(2)],
  ['Jug', 'Krug', 4, cp(2)],
  ['Ladder', 'Leiter', 25, sp(1)],
  ['Lamp', 'Lampe', 1, sp(5)],
  ['Lantern, Bullseye', 'Blendlaterne', 2, gp(10)],
  ['Lantern, Hooded', 'Laterne, abdeckbar', 2, gp(5)],
  ['Lock', 'Schloss', 1, gp(10)],
  ['Magnifying Glass', 'Lupe', 0, gp(100)],
  ['Manacles', 'Handschellen', 6, gp(2)],
  ['Map', 'Karte', 0, gp(1)],
  ['Mirror', 'Spiegel', 0.5, gp(5)],
  ['Net', 'Netz', 3, gp(1)],
  ['Oil', 'Öl', 1, sp(1)],
  ['Paper', 'Papier', 0, sp(2)],
  ['Parchment', 'Pergament', 0, sp(1)],
  ['Perfume', 'Parfüm', 0, gp(5)],
  ['Poison, Basic', 'Gift, einfach', 0, gp(100)],
  ['Pole', 'Stange', 7, cp(5)],
  ['Pot, Iron', 'Topf, Eisen', 10, gp(2)],
  ['Potion of Healing', 'Heiltrank', 0.5, gp(50)],
  ['Pouch', 'Beutel', 1, sp(5)],
  ['Priest’s Pack', 'Priesterausrüstung', 29, gp(33)],
  ['Quiver', 'Köcher', 1, gp(1)],
  ['Ram, Portable', 'Rammbock, tragbar', 35, gp(4)],
  ['Rations', 'Rationen', 2, sp(5)],
  ['Robe', 'Robe', 4, gp(1)],
  ['Rope', 'Seil', 5, gp(1)],
  ['Sack', 'Sack', 0.5, cp(1)],
  ['Scholar’s Pack', 'Gelehrtenausrüstung', 22, gp(40)],
  ['Shovel', 'Schaufel', 5, gp(2)],
  ['Signal Whistle', 'Signalpfeife', 0, cp(5)],
  ['Spikes, Iron', 'Stachel, Eisen', 5, gp(1)],
  ['Spyglass', 'Fernrohr', 1, gp(1000)],
  ['String', 'Schnur', 0, sp(1)],
  ['Tent', 'Zelt', 20, gp(2)],
  ['Tinderbox', 'Zunderkästchen', 1, sp(5)],
  ['Torch', 'Fackel', 1, cp(1)],
  ['Vial', 'Phiole', 0, gp(1)],
  ['Waterskin', 'Trinkschlauch', 5, sp(2)],
];

/** Slugs where the default slugify reads badly */
const GEAR_SLUGS = {
  'Bottle, Glass': 'glass-bottle',
  'Case, Crossbow Bolt': 'crossbow-bolt-case',
  'Case, Map or Scroll': 'map-or-scroll-case',
  'Clothes, Fine': 'fine-clothes',
  'Clothes, Traveler’s': 'travelers-clothes',
  'Lantern, Bullseye': 'bullseye-lantern',
  'Lantern, Hooded': 'hooded-lantern',
  'Poison, Basic': 'basic-poison',
  'Pot, Iron': 'iron-pot',
  'Ram, Portable': 'portable-ram',
  'Spikes, Iron': 'iron-spikes',
};

/** Pack contents (item slug, quantity), from the pack descriptions */
const PACKS = {
  'burglars-pack': [
    ['backpack', 1], ['ball-bearings', 1], ['bell', 1], ['candle', 10], ['crowbar', 1], ['hooded-lantern', 1],
    ['oil', 7], ['rations', 5], ['rope', 1], ['tinderbox', 1], ['waterskin', 1],
  ],
  'diplomats-pack': [
    ['chest', 1], ['fine-clothes', 1], ['ink', 1], ['ink-pen', 5], ['lamp', 1], ['map-or-scroll-case', 2],
    ['oil', 4], ['paper', 5], ['parchment', 5], ['perfume', 1], ['tinderbox', 1],
  ],
  'dungeoneers-pack': [
    ['backpack', 1], ['caltrops', 1], ['crowbar', 1], ['oil', 2], ['rations', 10], ['rope', 1], ['tinderbox', 1],
    ['torch', 10], ['waterskin', 1],
  ],
  'entertainers-pack': [
    ['backpack', 1], ['bedroll', 1], ['bell', 1], ['bullseye-lantern', 1], ['costume', 3], ['mirror', 1],
    ['oil', 8], ['rations', 9], ['tinderbox', 1], ['waterskin', 1],
  ],
  'explorers-pack': [
    ['backpack', 1], ['bedroll', 1], ['oil', 2], ['rations', 10], ['rope', 1], ['tinderbox', 1], ['torch', 10],
    ['waterskin', 1],
  ],
  'priests-pack': [
    ['backpack', 1], ['blanket', 1], ['holy-water', 1], ['lamp', 1], ['rations', 7], ['robe', 1], ['tinderbox', 1],
  ],
  'scholars-pack': [['backpack', 1], ['book', 1], ['ink', 1], ['ink-pen', 1], ['lamp', 1], ['oil', 10], ['parchment', 10], ['tinderbox', 1]],
};

/**
 * Variant tables of adventuring gear: heading EN/DE, group, [name EN, name DE, weight, cost][]
 * @type {{ heading: Text, group: string, slugPrefix?: string, entries: [string, string, number, number][] }[]}
 */
const GEAR_VARIANTS = [
  {
    heading: t('Arcane Focus', 'Arkaner Fokus'),
    group: 'arcane-focus',
    entries: [
      ['Crystal', 'Kristall', 1, gp(10)],
      ['Orb', 'Kugel', 3, gp(20)],
      ['Rod', 'Rute', 2, gp(10)],
      ['Staff', 'Stab', 4, gp(5)],
      ['Wand', 'Zauberstab', 1, gp(10)],
    ],
  },
  {
    heading: t('Druidic Focus', 'Druidischer Fokus'),
    group: 'druidic-focus',
    entries: [
      ['Sprig of Mistletoe', 'Mistelzweig', 0, gp(1)],
      ['Wooden Staff', 'Holzstab', 4, gp(5)],
      ['Yew Wand', 'Zauberstab aus Eibe', 1, gp(10)],
    ],
  },
  {
    heading: t('Holy Symbol', 'Heiliges Symbol'),
    group: 'holy-symbol',
    entries: [
      ['Amulet', 'Amulett', 1, gp(5)],
      ['Emblem', 'Emblem', 0, gp(5)],
      ['Reliquary', 'Reliquie', 2, gp(5)],
    ],
  },
];

/** Ammunition table: name EN, name DE, quantity, storage, weight, cost */
const AMMUNITION = /** @type {const} */ ([
  ['Arrows', 'Pfeile', 20, 'quiver', 1, gp(1)],
  ['Bolts', 'Bolzen', 20, 'crossbow-bolt-case', 1.5, gp(1)],
  ['Firearm Bullets', 'Munition (Feuerwaffe)', 10, 'pouch', 2, gp(3)],
  ['Sling Bullets', 'Munition (Schleuder)', 20, 'pouch', 1.5, cp(4)],
  ['Needles', 'Pfeile (Blasrohr)', 50, 'pouch', 1, gp(1)],
]);

/** @returns {ItemSource[]} */
function gear() {
  /** @type {ItemSource[]} */
  const list = GEAR.map(([en, de, weight, cost]) => {
    const slug = GEAR_SLUGS[/** @type {keyof typeof GEAR_SLUGS} */ (en)] ?? slugify(en);
    const contents = PACKS[/** @type {keyof typeof PACKS} */ (slug)];
    return {
      slug,
      category: 'gear',
      name: t(en, de),
      heading: t(en, de),
      data: {
        cost,
        ...(weight ? { weight } : {}),
        ...(contents ? { contents: contents.map(([item, quantity]) => ({ item, quantity })) } : {}),
      },
    };
  });
  for (const variants of GEAR_VARIANTS) {
    for (const [en, de, weight, cost] of variants.entries) {
      list.push({
        slug: slugify(en),
        category: 'gear',
        name: t(en, de),
        heading: variants.heading,
        data: { cost, ...(weight ? { weight } : {}), groups: [variants.group] },
      });
    }
  }
  for (const [en, de, quantity, storage, weight, cost] of AMMUNITION) {
    list.push({
      slug: slugify(en),
      category: 'gear',
      name: t(en, de),
      heading: t('Ammunition', 'Geschosse'),
      data: { cost, weight, bundle: { quantity, storage } },
    });
  }
  list.push(
    // Part of the Wizard's starting equipment; described in the Wizard's Spellcasting feature
    { slug: 'spellbook', category: 'gear', name: t('Spellbook', 'Zauberbuch'), data: {} },
    {
      slug: 'spell-scroll-cantrip',
      category: 'gear',
      name: t('Spell Scroll (Cantrip)', 'Zauberschriftrolle (Zaubertrick)'),
      heading: t('Spell Scroll', 'Zauberschriftrolle'),
      data: { cost: gp(30) },
    },
    {
      slug: 'spell-scroll-level-1',
      category: 'gear',
      name: t('Spell Scroll (Level 1)', 'Zauberschriftrolle (1. Grad)'),
      heading: t('Spell Scroll', 'Zauberschriftrolle'),
      data: { cost: gp(50) },
    },
  );
  return list;
}

/** @returns {ItemSource[]} */
export function itemSources() {
  return [...weapons(), ...armor(), ...tools(), ...gear()];
}
