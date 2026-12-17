// @ts-check
/**
 * Magic items of SRD 5.2.1 ("Magic Items A–Z", plan
 * documentation/20261217_plan_srd_magic_items.md, phase M1).
 *
 * The German chapter is sorted by German names, so every entry pairs its
 * English and German heading by hand. Rarity, attunement and category come
 * from the English type line (scripts/srd/lib/magicitems.mjs); the type line
 * itself is kept in both languages.
 *
 * Entries with several rarities ("+1, +2, or +3", "Rarity Varies") become
 * one item per variant with its own rarity; the text is the same on every
 * variant. Variants that exist as gear in "Equipment" (Potion of Healing,
 * Spell Scroll of a cantrip or level 1) keep their gear entry, which gets
 * the magic data.
 */
import { slugify, t } from './common.mjs';

/** @typedef {import('./common.mjs').Text} Text */
/** @typedef {'common'|'uncommon'|'rare'|'very-rare'|'legendary'|'artifact'} Rarity */
/**
 * @typedef {object} MagicVariant
 * @property {string} slug
 * @property {Text} name
 * @property {Rarity} rarity
 * @property {string} [gear]   slug of the gear item in "Equipment" that this variant is
 * @property {number} [value]  value in GP when it isn't the rarity's (Spell Scrolls)
 * @property {Mechanics} [data] mechanics of this variant (a Shield +2's bonus, a potion's healing)
 */
/**
 * Mechanics the build adds to an item's data (plan
 * documentation/20261217_plan_srd_magic_items.md, M2): `base` is the slug of
 * the mundane weapon or armor whose data the item copies (default: the one
 * the type line names, when it names exactly one), `weapon` changes that
 * copy (the Sun Blade deals Radiant damage), `bonus` and `use` as in
 * ItemData; `spells` and `charges` as in ItemData.
 * @typedef {object} Mechanics
 * @property {string} [base]
 * @property {Record<string, unknown>} [weapon]
 * @property {{ weapon?: number, armorClass?: number }} [bonus]
 * @property {Record<string, unknown>} [use]
 * @property {unknown[]} [spells]
 * @property {{ max: number, recharge: string }} [charges]
 */
/**
 * @typedef {object} MagicItemSource
 * @property {string} en              English heading
 * @property {string} de              German heading
 * @property {MagicVariant[]} [variants]
 * @property {boolean} [consumable]   used up when used: half the value
 * @property {Record<'en'|'de', [string, string][]>} [fixes]  text repairs of the PDF extraction
 * @property {Partial<Record<'en'|'de', string>>} [typeWords]  item type where the PDF misprints it
 * @property {Mechanics} [data]   mechanics of the item (and of all its variants)
 */

/**
 * Variants "+1, +2, or +3" with the rarities of the type line; `bonus` names
 * what the +N adds to, for items whose base is fixed (the Shield)
 */
const plus = (/** @type {string} */ en, /** @type {string} */ de, /** @type {[Rarity, Rarity, Rarity]} */ rarities, /** @type {'weapon' | 'armorClass' | undefined} */ bonus = undefined) =>
  rarities.map((rarity, i) => ({
    slug: slugify(`${en} ${i + 1}`),
    name: t(`${en}, +${i + 1}`, `${de} +${i + 1}`),
    rarity,
    ...(bonus ? { data: { bonus: { [bonus]: i + 1 } } } : {}),
  }));

/** Staffs that can be wielded as a magic Quarterstaff with this bonus */
const quarterstaff = (/** @type {number} */ bonus) => ({ base: 'quarterstaff', bonus: { weapon: bonus } });

/** Variants named "<item> (<kind>)" */
const kinds = (/** @type {Text} */ item, /** @type {[string, string, Rarity][]} */ list) =>
  list.map(([en, de, rarity]) => ({ slug: slugify(`${item.en} ${en}`), name: t(`${item.en} (${en})`, `${item.de} (${de})`), rarity }));

const GIANTS = /** @type {const} */ ([
  ['hill', 'Hügel'],
  ['frost or stone', 'Frost oder Stein'],
  ['fire', 'Feuer'],
  ['cloud', 'Wolken'],
  ['storm', 'Sturm'],
]);

/** Spell Scroll levels: German name part, rarity, value in GP (twice the scribing cost) */
const SCROLLS = /** @type {const} */ ([
  [2, 'uncommon', 200],
  [3, 'uncommon', 300],
  [4, 'rare', 2000],
  [5, 'rare', 3000],
  [6, 'very-rare', 20000],
  [7, 'very-rare', 25000],
  [8, 'very-rare', 30000],
  [9, 'legendary', 100000],
]);

/** @type {MagicItemSource[]} */
export const MAGIC_ITEMS = [
  { en: 'Adamantine Armor', de: 'Adamantrüstung' },
  { en: 'Ammunition, +1, +2, or +3', de: 'Geschoss +1, +2 oder +3', consumable: true, variants: plus('Ammunition', 'Geschoss', ['uncommon', 'rare', 'very-rare']) },
  { en: 'Ammunition of Slaying', de: 'Geschoss des Tötens', consumable: true },
  { en: 'Amulet of Health', de: 'Amulett der Gesundheit' },
  { en: 'Amulet of Proof against Detection and Location', de: 'Amulett des Schutzes gegen Ortung und Ausspähung' },
  { en: 'Amulet of the Planes', de: 'Amulett der Ebenen' },
  { en: 'Animated Shield', de: 'Belebter Schild' },
  { en: 'Apparatus of the Crab', de: 'Apparat der Krabbe' },
  { en: 'Armor, +1, +2, or +3', de: 'Rüstung +1, +2 oder +3', variants: plus('Armor', 'Rüstung', ['rare', 'very-rare', 'legendary']) },
  { en: 'Armor of Invulnerability', de: 'Rüstung der Unverwundbarkeit' },
  { en: 'Armor of Resistance', de: 'Rüstung der Resistenz' },
  { en: 'Armor of Vulnerability', de: 'Rüstung der Verwundbarkeit' },
  { en: 'Arrow-Catching Shield', de: 'Pfeilfangender Schild' },
  { en: 'Bag of Beans', de: 'Bohnenbeutel', fixes: { en: [], de: [['SG20Konstitutionsrettungswurf', 'SG-20-Konstitutionsrettungswurf']] } },
  { en: 'Bag of Devouring', de: 'Fraßbeutel' },
  { en: 'Bag of Holding', de: 'Nimmervoller Beutel' },
  { en: 'Bag of Tricks', de: 'Trickbeutel' },
  { en: 'Bead of Force', de: 'Perle der Kraft', consumable: true },
  { en: 'Bead of Nourishment', de: 'Perle der Ernährung', consumable: true },
  { en: 'Belt of Dwarvenkind', de: 'Zwergischer Gürtel' },
  {
    en: 'Belt of Giant Strength',
    de: 'Gürtel der Riesenstärke',
    variants: kinds(
      t('Belt of Giant Strength', 'Gürtel der Riesenstärke'),
      GIANTS.map(([en, de], i) => [en, de, /** @type {Rarity[]} */ (['rare', 'very-rare', 'very-rare', 'legendary', 'legendary'])[i]]),
    ),
  },
  { en: 'Berserker Axe', de: 'Berserkeraxt' },
  { en: 'Boots of Elvenkind', de: 'Stiefel der Elfen' },
  { en: 'Boots of Levitation', de: 'Stiefel des Schwebens' },
  { en: 'Boots of Speed', de: 'Stiefel der Geschwindigkeit' },
  { en: 'Boots of Striding and Springing', de: 'Stiefel des Schreitens und Springens' },
  { en: 'Boots of the Winterlands', de: 'Stiefel der Winterlande' },
  { en: 'Bowl of Commanding Water Elementals', de: 'Schale der Wasserelementar-Herrschaft' },
  { en: 'Bracers of Archery', de: 'Armschienen des Bogenschützen' },
  { en: 'Bracers of Defense', de: 'Armschienen der Verteidigung' },
  { en: 'Brazier of Commanding Fire Elementals', de: 'Feuerschale der Feuerelementar-Herrschaft' },
  { en: 'Brooch of Shielding', de: 'Brosche des Abschirmens' },
  { en: 'Broom of Flying', de: 'Flugbesen' },
  { en: 'Candle of Invocation', de: 'Kerze der Anrufung' },
  { en: 'Cape of the Mountebank', de: 'Umhang des Scharlatans' },
  { en: 'Carpet of Flying', de: 'Fliegender Teppich' },
  { en: 'Censer of Controlling Air Elementals', de: 'Rauchfass der Luftelementar-Herrschaft' },
  { en: 'Chime of Opening', de: 'Glocke des Öffnens' },
  { en: 'Circlet of Blasting', de: 'Diadem des Versengens' },
  { en: 'Cloak of Arachnida', de: 'Umhang der Spinnentiere' },
  { en: 'Cloak of Displacement', de: 'Umhang der Verlagerung' },
  { en: 'Cloak of Elvenkind', de: 'Umhang der Elfen' },
  { en: 'Cloak of Invisibility', de: 'Umhang der Unsichtbarkeit' },
  { en: 'Cloak of Protection', de: 'Umhang des Schutzes', data: { bonus: { armorClass: 1 } } },
  { en: 'Cloak of the Bat', de: 'Umhang der Fledermaus' },
  { en: 'Cloak of the Manta Ray', de: 'Umhang des Mantarochens' },
  { en: 'Crystal Ball', de: 'Kristallkugel' },
  { en: 'Crystal Ball of Mind Reading', de: 'Kristallkugel des Gedankenlesens' },
  { en: 'Crystal Ball of Telepathy', de: 'Kristallkugel der Telepathie' },
  { en: 'Crystal Ball of True Seeing', de: 'Kristallkugel des Wahren Blicks' },
  { en: 'Cube of Force', de: 'Würfel der Kraft' },
  { en: 'Cubic Gate', de: 'Würfel der Ebenen' },
  { en: 'Dagger of Venom', de: 'Dolch des Gifts', data: { bonus: { weapon: 1 } } },
  { en: 'Dancing Sword', de: 'Tanzendes Schwert' },
  { en: 'Decanter of Endless Water', de: 'Karaffe des Endlosen Wassers' },
  {
    en: 'Deck of Illusions',
    de: 'Karten der Illusionen',
    // The footnote asterisk would read as emphasis in our Markdown; the note below the table says what it means
    fixes: {
      en: [
        ['| Illusion* |', '| Illusion |'],
        ['\n\n*Stat blocks for', '\n\nStat blocks for'],
      ],
      de: [
        ['HobgoblinKrieger', 'Hobgoblin-Krieger'],
        ['| Illusion* |', '| Illusion |'],
        ['\n\n*Wertekästen für', '\n\nWertekästen für'],
      ],
    },
  },
  { en: 'Defender', de: 'Verteidiger' },
  { en: 'Demon Armor', de: 'Dämonenrüstung' },
  { en: 'Dimensional Shackles', de: 'Dimensionsfesseln' },
  { en: 'Dragon Orb', de: 'Kugel der Drachen', fixes: { en: [], de: [['RettungswurfSG 18', 'Rettungswurf-SG 18']] } },
  { en: 'Dragon Scale Mail', de: 'Drachenschuppenpanzer', data: { bonus: { armorClass: 1 } } },
  { en: 'Dragon Slayer', de: 'Drachentöter' },
  { en: 'Dust of Disappearance', de: 'Staub des Verschwindens', consumable: true },
  { en: 'Dust of Dryness', de: 'Staub der Trockenheit', consumable: true },
  { en: 'Dust of Sneezing and Choking', de: 'Staub des Niesens und Erstickens', consumable: true },
  { en: 'Dwarven Plate', de: 'Zwergische Ritterrüstung' },
  { en: 'Dwarven Thrower', de: 'Zwergischer Wurfhammer', data: { bonus: { weapon: 3 } } },
  { en: 'Efficient Quiver', de: 'Effizienter Köcher' },
  { en: 'Efreeti Bottle', de: 'Ifrit-Flasche' },
  { en: 'Elemental Gem', de: 'Elementarer Edelstein', consumable: true },
  { en: 'Elixir of Health', de: 'Elixier der Gesundheit' },
  { en: 'Elven Chain', de: 'Elfenrüstung' },
  { en: 'Energy Bow', de: 'Energiebogen' },
  { en: 'Eversmoking Bottle', de: 'Rauchflasche' },
  { en: 'Eyes of Charming', de: 'Augen der Bezauberung' },
  { en: 'Eyes of Minute Seeing', de: 'Augen des Präzisen Sehens' },
  { en: 'Eyes of the Eagle', de: 'Augen des Adlers' },
  {
    en: 'Feather Token',
    de: 'Federfigur',
    consumable: true,
    variants: kinds(t('Feather Token', 'Federfigur'), [
      ['Anchor', 'Anker', 'uncommon'],
      ['Bird', 'Vogel', 'rare'],
      ['Fan', 'Fächer', 'uncommon'],
      ['Swan Boat', 'Schwanenboot', 'rare'],
      ['Tree', 'Baum', 'uncommon'],
      ['Whip', 'Peitsche', 'rare'],
    ]),
  },
  {
    en: 'Figurine of Wondrous Power',
    de: 'Figur der wundersamen Kraft',
    fixes: {
      en: [
        ['carved in **Giant Fly** the likeness of a horsefly, can become a (see', 'carved in the likeness of a horsefly, can become a **Giant Fly** (see'],
        ['**Goat of Terror.**\n\n**Giant** This figurine can become a **Goat**', '**Goat of Terror.** This figurine can become a **Giant Goat**'],
        ['can become a **Riding** Large goat with the same statistics as a **Horse**', 'can become a Large goat with the same statistics as a **Riding Horse**'],
        ['**Goat of Travail.**\n\n**Giant** This figurine can become a **Goat**', '**Goat of Travail.** This figurine can become a **Giant Goat**'],
      ],
      de: [],
    },
    variants: kinds(t('Figurine of Wondrous Power', 'Figur der wundersamen Kraft'), [
      ['Bronze Griffon', 'Bronze-Greif', 'rare'],
      ['Ebony Fly', 'Ebenholz-Fliege', 'rare'],
      ['Golden Lions', 'Goldene Löwen', 'rare'],
      ['Ivory Goats', 'Elfenbein-Ziegen', 'rare'],
      ['Marble Elephant', 'Marmor-Elefant', 'rare'],
      ['Obsidian Steed', 'Obsidian-Pferd', 'very-rare'],
      ['Onyx Dog', 'Onyx-Hund', 'rare'],
      ['Serpentine Owl', 'Serpentin-Eule', 'rare'],
      ['Silver Raven', 'Silberrabe', 'uncommon'],
    ]),
  },
  { en: 'Flame Tongue', de: 'Flammenzunge' },
  { en: 'Folding Boat', de: 'Faltboot' },
  { en: 'Frost Brand', de: 'Frostbrand' },
  { en: 'Gauntlets of Ogre Power', de: 'Panzerhandschuhe der Ogerkraft' },
  { en: 'Gem of Brightness', de: 'Edelstein der Helligkeit' },
  { en: 'Gem of Seeing', de: 'Edelstein des Sehens' },
  { en: 'Giant Slayer', de: 'Riesentöter' },
  { en: 'Glamoured Studded Leather', de: 'Verzaubertes Beschlagenes Leder', data: { bonus: { armorClass: 1 } } },
  { en: 'Gloves of Missile Snaring', de: 'Handschuhe des Geschossfangens' },
  { en: 'Gloves of Swimming and Climbing', de: 'Handschuhe des Schwimmens und Kletterns' },
  { en: 'Gloves of Thievery', de: 'Handschuhe des Diebstahls' },
  { en: 'Goggles of Night', de: 'Nachtbrille' },
  { en: 'Hammer of Thunderbolts', de: 'Hammer des Blitzschlags' },
  { en: 'Handy Haversack', de: 'Praktischer Rucksack' },
  { en: 'Hat of Disguise', de: 'Hut der Verkleidung' },
  {
    en: 'Hat of Many Spells',
    de: 'Hut der Vielen Zauber',
    fixes: {
      en: [],
      de: [
        ['(VergrößernEffekt)', '(Vergrößern-Effekt)'],
        ['(VerkleinernEffekt)', '(Verkleinern-Effekt)'],
      ],
    },
  },
  { en: 'Headband of Intellect', de: 'Stirnband der Intelligenz' },
  { en: 'Helm of Brilliance', de: 'Helm der Pracht' },
  { en: 'Helm of Comprehending Languages', de: 'Helm des Sprachenverstehens' },
  { en: 'Helm of Telepathy', de: 'Helm der Telepathie' },
  { en: 'Helm of Teleportation', de: 'Helm der Teleportation' },
  { en: 'Holy Avenger', de: 'Heiliger Rächer' },
  { en: 'Horn of Blasting', de: 'Horn der Sprengung' },
  {
    en: 'Horn of Valhalla',
    de: 'Horn von Walhalla',
    variants: kinds(t('Horn of Valhalla', 'Horn von Walhalla'), [
      ['Silver', 'Silber', 'rare'],
      ['Brass', 'Messing', 'rare'],
      ['Bronze', 'Bronze', 'very-rare'],
      ['Iron', 'Eisen', 'legendary'],
    ]),
  },
  { en: 'Horseshoes of a Zephyr', de: 'Hufeisen des Zephyrs' },
  { en: 'Horseshoes of Speed', de: 'Hufeisen der Geschwindigkeit' },
  { en: 'Immovable Rod', de: 'Unbewegliches Zepter' },
  { en: 'Instant Fortress', de: 'Flotte Festung' },
  {
    en: 'Ioun Stone',
    de: 'Ioun-Stein',
    variants: kinds(t('Ioun Stone', 'Ioun-Stein'), [
      ['Absorption', 'Absorption', 'very-rare'],
      ['Agility', 'Agilität', 'very-rare'],
      ['Awareness', 'Wahrnehmung', 'rare'],
      ['Fortitude', 'Standhaftigkeit', 'very-rare'],
      ['Greater Absorption', 'Höhere Absorption', 'legendary'],
      ['Insight', 'Erkenntnis', 'very-rare'],
      ['Intellect', 'Verstand', 'very-rare'],
      ['Leadership', 'Führungskraft', 'very-rare'],
      ['Mastery', 'Meisterschaft', 'legendary'],
      ['Protection', 'Schutz', 'rare'],
      ['Regeneration', 'Regeneration', 'legendary'],
      ['Reserve', 'Reserve', 'rare'],
      ['Strength', 'Stärke', 'very-rare'],
      ['Sustenance', 'Ernährung', 'rare'],
    ]).map((variant) => (variant.slug === 'ioun-stone-protection' ? { ...variant, data: { bonus: { armorClass: 1 } } } : variant)),
  },
  { en: 'Iron Bands', de: 'Eisenbänder' },
  { en: 'Iron Flask', de: 'Eiserne Flasche' },
  { en: 'Javelin of Lightning', de: 'Wurfspeer des Blitzes' },
  { en: 'Lantern of Revealing', de: 'Laterne der Enttarnung' },
  { en: 'Luck Blade', de: 'Glücksklinge' },
  { en: 'Mace of Disruption', de: 'Streitkolben des Zusammenbruchs' },
  { en: 'Mace of Smiting', de: 'Streitkolben des Niederstreckens', data: { bonus: { weapon: 1 } } },
  { en: 'Mace of Terror', de: 'Streitkolben des Terrors' },
  { en: 'Mantle of Spell Resistance', de: 'Mantel der Zauberresistenz' },
  { en: 'Manual of Bodily Health', de: 'Handbuch der Körperlichen Gesundheit' },
  { en: 'Manual of Gainful Exercise', de: 'Handbuch der Körperlichen Ertüchtigung' },
  { en: 'Manual of Golems', de: 'Handbuch der Golems' },
  { en: 'Manual of Quickness of Action', de: 'Handbuch des Schnellen Handelns' },
  { en: 'Marvelous Pigments', de: 'Wunderfarben' },
  { en: 'Medallion of Thoughts', de: 'Medaillon der Gedanken' },
  { en: 'Mirror of Life Trapping', de: 'Seelenspiegel' },
  { en: 'Mithral Armor', de: 'Mithralrüstung' },
  { en: 'Mysterious Deck', de: 'Mysteriöse Karten' },
  { en: 'Necklace of Adaptation', de: 'Halskette der Anpassung' },
  { en: 'Necklace of Fireballs', de: 'Halskette der Feuerbälle' },
  { en: 'Necklace of Prayer Beads', de: 'Halskette der Gebetsperlen' },
  { en: 'Nine Lives Stealer', de: 'Dieb der Neun Leben' },
  { en: 'Oathbow', de: 'Schwurbogen' },
  { en: 'Oil of Etherealness', de: 'Öl der Körperlosigkeit', consumable: true },
  { en: 'Oil of Sharpness', de: 'Öl der Schärfe', consumable: true },
  { en: 'Oil of Slipperiness', de: 'Öl der Glätte', consumable: true },
  { en: 'Pearl of Power', de: 'Perle der Macht' },
  { en: 'Periapt of Health', de: 'Anhänger der Gesundheit' },
  { en: 'Periapt of Proof against Poison', de: 'Anhänger des Giftschutzes' },
  { en: 'Periapt of Wound Closure', de: 'Anhänger der Wundheilung' },
  { en: 'Philter of Love', de: 'Liebestrank', consumable: true },
  { en: 'Pipes of Haunting', de: 'Flöte des Unheimlichen' },
  { en: 'Pipes of the Sewers', de: 'Flöte des Rattenfängers' },
  { en: 'Plate Armor of Etherealness', de: 'Ritterrüstung der Körperlosigkeit' },
  { en: 'Portable Hole', de: 'Tragbares Loch' },
  { en: 'Potion of Animal Friendship', de: 'Trank der Tierfreundschaft', consumable: true },
  { en: 'Potion of Clairvoyance', de: 'Trank des Hellsehens', consumable: true },
  { en: 'Potion of Climbing', de: 'Trank des Kletterns', consumable: true },
  { en: 'Potion of Diminution', de: 'Trank der Verkleinerung', consumable: true },
  { en: 'Potion of Flying', de: 'Trank des Fliegens', consumable: true },
  { en: 'Potion of Gaseous Form', de: 'Trank der Gasförmigen Gestalt', consumable: true },
  {
    en: 'Potion of Giant Strength',
    de: 'Trank der Riesenstärke',
    consumable: true,
    variants: kinds(
      t('Potion of Giant Strength', 'Trank der Riesenstärke'),
      GIANTS.map(([en, de], i) => [en, de, /** @type {Rarity[]} */ (['uncommon', 'rare', 'rare', 'very-rare', 'legendary'])[i]]),
    ),
  },
  { en: 'Potion of Growth', de: 'Trank des Wachstums', consumable: true },
  {
    en: 'Potions of Healing',
    de: 'Heiltränke',
    consumable: true,
    variants: [
      { slug: 'potion-of-healing', name: t('Potion of Healing', 'Heiltrank'), rarity: 'common', gear: 'potion-of-healing' },
      { slug: 'potion-of-healing-greater', name: t('Potion of Healing (greater)', 'Trank der Mächtigen Heilung'), rarity: 'uncommon', data: { use: { category: 'consumable', consume: { verb: 'drink', heal: '4d4+4' } } } },
      { slug: 'potion-of-healing-superior', name: t('Potion of Healing (superior)', 'Trank der Überlegenen Heilung'), rarity: 'rare', data: { use: { category: 'consumable', consume: { verb: 'drink', heal: '8d4+8' } } } },
      { slug: 'potion-of-healing-supreme', name: t('Potion of Healing (supreme)', 'Trank der Höchsten Heilung'), rarity: 'very-rare', data: { use: { category: 'consumable', consume: { verb: 'drink', heal: '10d4+20' } } } },
    ],
  },
  { en: 'Potion of Heroism', de: 'Trank des Heldenmuts', consumable: true },
  { en: 'Potion of Invisibility', de: 'Trank der Unsichtbarkeit', consumable: true },
  { en: 'Potion of Invulnerability', de: 'Trank der Unverwundbarkeit', consumable: true },
  { en: 'Potion of Longevity', de: 'Trank der Langlebigkeit', consumable: true },
  { en: 'Potion of Mind Reading', de: 'Trank des Gedankenlesens', consumable: true },
  { en: 'Potion of Poison', de: 'Trank des Gifts', consumable: true },
  { en: 'Potion of Resistance', de: 'Trank der Resistenz', consumable: true },
  { en: 'Potion of Speed', de: 'Trank der Geschwindigkeit', consumable: true },
  { en: 'Potion of Vitality', de: 'Trank der Vitalität', consumable: true },
  { en: 'Potion of Water Breathing', de: 'Trank der Wasseratmung', consumable: true },
  {
    en: 'Quarterstaff of the Acrobat',
    de: 'Kampfstab des Akrobaten',
    fixes: {
      en: [
        ['(Quarterstaff and 10-Foot Pole**\n\n**Forms Only).**', '(Quarterstaff and 10-Foot Pole Forms Only).**'],
      ],
      de: [['(nur als Kampfstab und als**\n\n**Drei-Meter-Stange):**', '(nur als Kampfstab und als Drei-Meter-Stange):**']],
    },
    data: { bonus: { weapon: 2 } },
  },
  { en: 'Ring of Animal Influence', de: 'Ring des Tierumgangs' },
  { en: 'Ring of Djinni Summoning', de: 'Ring der Dschinni-Beschwörung' },
  { en: 'Ring of Elemental Command', de: 'Ring der Elementar-Herrschaft' },
  { en: 'Ring of Evasion', de: 'Ring des Ausweichens' },
  { en: 'Ring of Feather Falling', de: 'Ring des Federfalls' },
  { en: 'Ring of Free Action', de: 'Ring der Bewegungsfreiheit' },
  { en: 'Ring of Invisibility', de: 'Ring der Unsichtbarkeit' },
  { en: 'Ring of Jumping', de: 'Ring des Springens' },
  { en: 'Ring of Mind Shielding', de: 'Ring der Gedankenabschirmung' },
  { en: 'Ring of Protection', de: 'Ring des Schutzes', data: { bonus: { armorClass: 1 } } },
  { en: 'Ring of Regeneration', de: 'Ring der Regeneration' },
  { en: 'Ring of Resistance', de: 'Ring der Resistenz' },
  { en: 'Ring of Shooting Stars', de: 'Ring der Sternschnuppen' },
  { en: 'Ring of Spell Storing', de: 'Ring des Zauberspeichers' },
  { en: 'Ring of Spell Turning', de: 'Ring des Zauberwendens' },
  { en: 'Ring of Swimming', de: 'Ring des Schwimmens' },
  { en: 'Ring of Telekinesis', de: 'Ring der Telekinese' },
  { en: 'Ring of the Ram', de: 'Ring des Widders' },
  { en: 'Ring of Three Wishes', de: 'Ring der Drei Wünsche' },
  { en: 'Ring of Warmth', de: 'Ring der Wärme' },
  { en: 'Ring of Water Walking', de: 'Ring des Wasserwandelns' },
  { en: 'Ring of X-ray Vision', de: 'Ring der Durchsicht' },
  { en: 'Robe of Eyes', de: 'Robe der Augen' },
  { en: 'Robe of Scintillating Colors', de: 'Robe der Schillernden Farben' },
  { en: 'Robe of Stars', de: 'Robe der Sterne' },
  { en: 'Robe of the Archmagi', de: 'Robe der Erzmagier' },
  { en: 'Robe of Useful Items', de: 'Robe der Nützlichen Dinge' },
  { en: 'Rod of Absorption', de: 'Zepter der Absorption' },
  { en: 'Rod of Alertness', de: 'Zepter der Wachsamkeit' },
  // Its other forms (Battleaxe, Spear) stay text; the sheet attacks with the Mace form
  { en: 'Rod of Lordly Might', de: 'Zepter der Herrschaftlichen Macht', data: { base: 'mace', bonus: { weapon: 3 } } },
  { en: 'Rod of Resurrection', de: 'Zepter der Auferstehung' },
  { en: 'Rod of Rulership', de: 'Zepter der Herrschaft' },
  { en: 'Rod of Security', de: 'Zepter der Sicherheit' },
  { en: 'Rope of Climbing', de: 'Seil des Kletterns' },
  { en: 'Rope of Entanglement', de: 'Fesselseil' },
  { en: 'Scarab of Protection', de: 'Skarabäus des Schutzes' },
  { en: 'Scimitar of Speed', de: 'Krummsäbel der Geschwindigkeit', data: { bonus: { weapon: 2 } } },
  { en: 'Sending Stones', de: 'Steine der Verständigung' },
  { en: 'Sentinel Shield', de: 'Wächterschild' },
  { en: 'Shield, +1, +2, or +3', de: 'Schild +1, +2 oder +3', variants: plus('Shield', 'Schild', ['uncommon', 'rare', 'very-rare'], 'armorClass') },
  { en: 'Shield of Missile Attraction', de: 'Schild der Geschossanziehung' },
  { en: 'Shield of the Cavalier', de: 'Schild des Kavaliers', data: { bonus: { armorClass: 2 } } },
  { en: 'Slippers of Spider Climbing', de: 'Schuhe des Spinnenkletterns' },
  { en: 'Sovereign Glue', de: 'Ewiger Leim' },
  { en: 'Spellguard Shield', de: 'Zauberabwehrschild' },
  {
    en: 'Spell Scroll',
    de: 'Zauberschriftrolle',
    variants: [
      { slug: 'spell-scroll-cantrip', name: t('Spell Scroll (Cantrip)', 'Zauberschriftrolle (Zaubertrick)'), rarity: 'common', gear: 'spell-scroll-cantrip' },
      { slug: 'spell-scroll-level-1', name: t('Spell Scroll (Level 1)', 'Zauberschriftrolle (1. Grad)'), rarity: 'common', gear: 'spell-scroll-level-1' },
      ...SCROLLS.map(([level, rarity, value]) => ({
        slug: `spell-scroll-level-${level}`,
        name: t(`Spell Scroll (Level ${level})`, `Zauberschriftrolle (${level}. Grad)`),
        rarity: /** @type {Rarity} */ (rarity),
        value,
      })),
    ],
  },
  { en: 'Sphere of Annihilation', de: 'Kugel der Auslöschung' },
  { en: 'Staff of Charming', de: 'Stab der Bezauberung' },
  { en: 'Staff of Fire', de: 'Stab des Feuers' },
  { en: 'Staff of Frost', de: 'Stab des Frosts' },
  { en: 'Staff of Healing', de: 'Stab der Heilung' },
  { en: 'Staff of Power', de: 'Stab der Macht', data: quarterstaff(2) },
  { en: 'Staff of Striking', de: 'Stab des Schlagens', data: quarterstaff(3) },
  { en: 'Staff of Swarming Insects', de: 'Stab der Insektenschwärme' },
  { en: 'Staff of the Magi', de: 'Stab der Magier', data: quarterstaff(2) },
  { en: 'Staff of the Python', de: 'Stab der Python' },
  { en: 'Staff of the Woodlands', de: 'Stab der Waldlande', data: quarterstaff(2) },
  { en: 'Staff of Thunder and Lightning', de: 'Stab des Blitzes und Donners', data: quarterstaff(2) },
  // The German SRD prints "Zauberstab" (wand) in its type line
  { en: 'Staff of Withering', de: 'Stab der Verkümmerung', typeWords: { de: 'Stab' } },
  { en: 'Stone of Controlling Earth Elementals', de: 'Stein der Erdelementar-Herrschaft' },
  { en: 'Stone of Good Luck (Luckstone)', de: 'Stein des Glücks (Glücksstein)' },
  {
    en: 'Sun Blade',
    de: 'Sonnenklinge',
    fixes: {
      en: [
        [
          'If you are proficient with Longswords or *Sun Blade*. Shortswords, you are proficient with the You gain',
          'If you are proficient with Longswords or Shortswords, you are proficient with the *Sun Blade*.\n\nYou gain',
        ],
      ],
      de: [],
    },
    // A Longsword with the Finesse property that deals Radiant damage
    data: { bonus: { weapon: 2 }, weapon: { damage: { dice: '1d8', type: 'radiant' }, properties: ['finesse', 'versatile'] } },
  },
  { en: 'Sword of Life Stealing', de: 'Schwert des Lebensentzugs' },
  { en: 'Sword of Sharpness', de: 'Schwert der Schärfe' },
  { en: 'Sword of Wounding', de: 'Schwert der Verwundung' },
  { en: 'Talisman of Pure Good', de: 'Talisman des Reinen Guten' },
  { en: 'Talisman of the Sphere', de: 'Talisman des Nichts' },
  { en: 'Talisman of Ultimate Evil', de: 'Talisman des Absolut Bösen' },
  { en: 'Thunderous Greatclub', de: 'Donnernder Zweihandknüppel' },
  { en: 'Tome of Clear Thought', de: 'Leitfaden des Klaren Denkens' },
  { en: 'Tome of Leadership and Influence', de: 'Leitfaden der Führungskraft und der Einflussnahme' },
  { en: 'Tome of Understanding', de: 'Leitfaden des Verständnisses' },
  { en: 'Trident of Fish Command', de: 'Dreizack der Fischherrschaft' },
  { en: 'Universal Solvent', de: 'Universelles Lösungsmittel' },
  { en: 'Vicious Weapon', de: 'Bösartige Waffe' },
  { en: 'Vorpal Sword', de: 'Henkersschwert' },
  { en: 'Wand of Binding', de: 'Zauberstab der Bindung' },
  { en: 'Wand of Enemy Detection', de: 'Zauberstab der Feindeslokalisierung' },
  { en: 'Wand of Fear', de: 'Zauberstab der Angst' },
  { en: 'Wand of Fireballs', de: 'Zauberstab der Feuerbälle' },
  { en: 'Wand of Lightning Bolts', de: 'Zauberstab der Blitzschläge' },
  { en: 'Wand of Magic Detection', de: 'Zauberstab der Magieerkennung' },
  { en: 'Wand of Magic Missiles', de: 'Zauberstab der Magischen Geschosse' },
  { en: 'Wand of Paralysis', de: 'Zauberstab der Paralyse' },
  { en: 'Wand of Polymorph', de: 'Zauberstab der Verwandlung' },
  { en: 'Wand of Secrets', de: 'Zauberstab der Geheimnisse' },
  {
    en: 'Wand of the War Mage, +1, +2, or +3',
    de: 'Zauberstab des Kriegsmagiers +1, +2 oder +3',
    variants: plus('Wand of the War Mage', 'Zauberstab des Kriegsmagiers', ['uncommon', 'rare', 'very-rare']),
  },
  { en: 'Wand of Web', de: 'Zauberstab des Netzes' },
  {
    en: 'Wand of Wonder',
    de: 'Zauberstab des Wunders',
    fixes: {
      en: [
        ['120-foothigh', '120-foot-high'],
        ['*Enlarge/ Reduce*', '*Enlarge/Reduce*'],
        ['*Enlarge/ Reduce*', '*Enlarge/Reduce*'],
      ],
      de: [],
    },
  },
  { en: 'Weapon, +1, +2, or +3', de: 'Waffe +1, +2 oder +3', variants: plus('Weapon', 'Waffe', ['uncommon', 'rare', 'very-rare']) },
  { en: 'Weapon of Warning', de: 'Waffe der Warnung' },
  { en: 'Well of Many Worlds', de: 'Brunnen der Vielen Welten' },
  { en: 'Wind Fan', de: 'Windfächer' },
  { en: 'Winged Boots', de: 'Geflügelte Stiefel' },
  { en: 'Wings of Flying', de: 'Zauberflügel' },
];
