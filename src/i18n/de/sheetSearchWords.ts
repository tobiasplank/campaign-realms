/** German search words of the character sheet, not shown (searchIndex.ts loads them with the first search). */
import type { texts as english } from '../en/sheetSearchWords';

export const texts: typeof english = {
  sheetSearchWords: {
    /** Other common names, comma separated: each is its own search term */
    abilityAliases: {
      str: "Kraft, Muskelkraft, Körperkraft",
      dex: "Gewandtheit, Beweglichkeit, Reflexe, Flinkheit",
      con: "Ausdauer, Zähigkeit, Widerstandskraft",
      int: "Verstand, Klugheit, Logik, Wissen",
      wis: "Willenskraft, Wille, Intuition, Scharfsinn",
      cha: "Ausstrahlung, Präsenz, Persönlichkeit, Charme",
    },
    skillAliases: {
      acrobatics: "Akrobat, Turnen, Balancieren, Gleichgewicht",
      "animal-handling": "Tiere, Umgang mit Tieren, Tierkunde, Abrichten, Reiten, Zähmen",
      arcana: "Arkanes, Arkana, Magiekunde, Zauberkunde, Magie",
      athletics: "Klettern, Schwimmen, Springen, Ringen, Kraftakt",
      deception: "Täuschung, Lügen, Bluffen, Verkleiden, Betrügen",
      history: "Geschichtskunde, Sagen, Legenden",
      insight: "Menschenkenntnis, Einsicht, Empathie, Durchschauen",
      intimidation: "Einschüchterung, Drohen, Bedrohen",
      investigation: "Nachforschung, Untersuchen, Ermitteln, Suchen, Recherche",
      medicine: "Medizin, Heilen, Erste Hilfe, Wundversorgung",
      nature: "Natur, Pflanzenkunde, Wildnis",
      perception: "Bemerken, Entdecken, Sinnesschärfe, Lauschen, Aufmerksamkeit",
      performance: "Darbietung, Vorführen, Musizieren, Singen, Tanzen, Schauspiel",
      persuasion: "Überzeugung, Überreden, Überredungskunst, Diplomatie, Verhandeln",
      religion: "Religionskunde, Götter, Glaube",
      "sleight-of-hand": "Taschendiebstahl, Stehlen, Taschenspielerei",
      stealth: "Schleichen, Verstecken, Verbergen, Tarnung",
      survival: "Überleben, Fährtensuche, Spurenlesen, Jagen, Orientierung",
    },
    /** Extra words per module; space separated */
    aliases: {
      checks: "wurf würfe probe attribut attributswurf",
      saves: "rettungswurf rettungswürfe wurf rettung",
      skills: "fertigkeit fertigkeiten wurf probe übung geübt",
      senses: "sinn sinne passiv sicht",
      defenses: "verteidigung resistenz resistent",
      weaknesses: "schwäche schwächen anfälligkeit anfällig verwundbar",
      attacks: "angriff angriffe waffe schaden treffer",
      uses: "nutzung nutzungen ressource erholung",
      standard: "aktion aktionen",
      slots: "zauberplatz zauberplätze platz plätze",
      spellcasting: "zauber zaubern magie zaubertrick",
      equipment: "gegenstand gegenstände ausrüstung inventar",
      classFeatures: "merkmal merkmale klasse",
      speciesTraits: "merkmal merkmale volk",
      feats: "talent talente",
      training: "übung übungen training",
      facts: "hintergrund gesinnung",
      story: "geschichte persönlichkeit",
      notes: "notiz notizen",
      companions: "begleiter kreatur kreaturen tier reittier vertrauter haustier",
    },
  },
};
