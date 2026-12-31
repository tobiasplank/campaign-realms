/** German texts of "Only for" and equipping from an item's details (see ../de.ts). */
import type { texts as english } from '../en/wearers';

export const texts: typeof english = {
  wearers: {
    fact: "Passt nur (Homebrew)",
    only: "Passt nur: {who}",
    who: {
      named: "bestimmte Charaktere",
      fields: { species: "{names} (Spezies)", classes: "{names} (Klasse)", backgrounds: "{names} (Hintergrund)", sizes: "{names} (Größe)" },
    },
    sheet: {
      equip: "Ausrüsten",
      equipped: "Ausgerüstet: {item}",
      locked: "Einstecken, tauschen und verkaufen geht trotzdem.",
      worn: "Der Gegenstand bleibt angelegt. Nach dem Ablegen lässt er sich nicht wieder ausrüsten.",
      allowed: "Ausnahme: Dieser Charakter darf den Gegenstand trotzdem ausrüsten.",
      allow: "Diesem Charakter erlauben",
      revoke: "Ausnahme zurücknehmen",
      allowDone: "Dieser Charakter darf den Gegenstand jetzt ausrüsten.",
      revokeDone: "Die Ausnahme gilt nicht mehr.",
      failed: "Das konnte nicht gespeichert werden. Versuch es bitte noch einmal.",
    },
    form: {
      title: "Wer es tragen kann",
      toggle: "Nur für bestimmte Träger",
      toggleHint: "Homebrew-Regel: Alle können den Gegenstand einstecken, tauschen und verkaufen. Ausrüsten kann ihn nur, wer passt.",
      species: "Spezies",
      classes: "Klasse",
      backgrounds: "Hintergrund",
      sizes: "Größe",
      characters: "Diese Charaktere dürfen immer",
      charactersHint: "Auch wenn der Rest nicht passt. Spieler sehen die Namen nicht.",
      everyone: "Alle",
      nobody: "Niemand zusätzlich",
      more: "Weitere hinzufügen",
      search: "{field} suchen",
      remove: "{name} entfernen",
      noMatches: "Nichts gefunden",
      gone: "Charakter, der nicht mehr in der Kampagne ist",
      namesShown: "Spieler lesen hier auch die Namen eigener Spezies, Klassen und Hintergründe, die sie sonst noch nicht kennen.",
      nothing: "Noch nichts gewählt, der Gegenstand passt allen.",
      all: "Alles davon muss passen. Innerhalb eines Felds reicht ein Treffer.",
    },
  },
};
