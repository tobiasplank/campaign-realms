/** German texts of what the values and parts of a character sheet mean (see ../de.ts). */
import type { texts as english } from '../en/sheetInfo';

export const texts: typeof english = {
  sheetInfo: {
    details: "Details zu {name}",
    checkTitle: "{ability}-Wurf",
    saveTitle: "{ability}-Rettungswurf",
    proficient: "Geübt",
    expertise: "Expertise: doppelt",
    howTo: "So funktioniert es",
    madeUp: "So entsteht der Wert",
    otherBonus: "Merkmale und Gegenstände",
    passive: "Passiver Wert",
    roll: "Würfeln",
    weapon: {
      hands: "In welcher Hand?",
      category: "Kategorie",
      properties: "Eigenschaften",
      mastery: "Meisterschaft",
      masteryKnown: "Du kennst diese Meisterschaft.",
      unarmed: "Ein Schlag, Tritt, Kopfstoß oder ähnlicher Hieb. Er braucht keine Waffe, ist immer verfügbar, und du bist darin geübt.",
    },
    use: {
      left: "Übrig",
      leftValue: "{left} von {max}",
      recharge: "Erneuert",
      noText: "Für diesen Zähler ist kein Regeltext hinterlegt.",
    },
  },
};
