// @ts-check
/**
 * SRD 5.1 magic items that the SRD 5.2.1 lacks (plan
 * documentation/20261217_plan_srd_magic_items.md, M3; user decision
 * 2026-12-17: additions only). Comparing the chapter "Magic Items A-Z" of
 * the SRD 5.1 with the 5.2.1 list leaves one item: Restorative Ointment.
 * Arrow of Slaying, Deck of Many Things, Iron Bands of Binding and Potion of
 * Healing are in the 5.2.1 under other names (Ammunition of Slaying,
 * Mysterious Deck, Iron Bands, Potions of Healing) and are not added again.
 *
 * English: the text of the English System Reference Document 5.1 by Wizards
 * of the Coast LLC (CC-BY-4.0). German: our own translation with the terms of
 * the German SRD 5.2.1; never taken from the German SRD 5.1, whose pages
 * carry a private-use note. Slugs carry the prefix `srd51-`; the value
 * follows the 5.2.1 table "Magic Item Values by Rarity".
 */
import { t } from './common.mjs';

export const MAGIC_ITEMS_51 = [
  {
    slug: 'srd51-restorative-ointment',
    category: 'magic_item',
    name: t('Restorative Ointment', 'Wiederherstellende Salbe'),
    description: t(
      'This glass jar, 3 inches in diameter, contains 1d4 + 1 doses of a thick mixture that smells faintly of aloe. The jar and its contents weigh 1/2 pound.\n\nAs an action, one dose of the ointment can be swallowed or applied to the skin. The creature that receives it regains 2d8 + 2 hit points, ceases to be poisoned, and is cured of any disease.',
      'Dieser Glastiegel mit einem Durchmesser von 7,5 Zentimetern enthält 1W4+1 Dosen einer dickflüssigen Mischung, die schwach nach Aloe riecht. Tiegel und Inhalt wiegen 250 Gramm.\n\nAls Aktion kann eine Dosis der Salbe geschluckt oder auf die Haut aufgetragen werden. Die Kreatur, die sie erhält, erhält 2W8+2 Trefferpunkte zurück, ist nicht mehr vergiftet und wird von jeder Krankheit geheilt.',
    ),
    data: {
      edition: '5.1',
      cost: 40000,
      weight: 0.5,
      magic: { rarity: 'uncommon', attunement: false, kind: 'wondrous', type: t('Wondrous Item', 'Wundersamer Gegenstand') },
      // A jar of 1d4 + 1 doses: each heals 2d8 + 2 and ends Poisoned (disease is not tracked on the sheet)
      use: { category: 'consumable', consume: { verb: 'apply', heal: '2d8+2', doses: '1d4+1', cures: ['poisoned'] } },
    },
  },
];
