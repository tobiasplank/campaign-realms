/** German texts of the choices after a rest (see ../de.ts). */
import type { texts as english } from '../en/restChoices';

export const texts: typeof english = {
  restChoices: {
    onlyAfterRest: { locked: "In dieser Kampagne änderst du vorbereitete Zauber nur nach einer Rast. Dein DM kann sie jederzeit anpassen.", open: "Du hast gerade gerastet und kannst deine vorbereiteten Zauber ändern.", learned: "Im Zauberbuch, aber gerade nicht vorbereitet: Wirken lassen sie sich so nicht, nur Rituale gehen auch ohne Vorbereitung." },
    title: "Nach der langen Rast",
    text: "Diese Wahlen darfst du laut Regeln nach jeder langen Rast ändern. Sie gelten sofort am Tisch und brauchen keine Freigabe.",
    titleShort: "Nach der kurzen Rast",
    textShort: "Diese Wahlen darfst du laut Regeln nach jeder kurzen Rast ändern. Sie gelten sofort am Tisch und brauchen keine Freigabe.",
    done: "Fertig",
    goOn: "So weiterspielen",
    fold: "Zuklappen",
    picked: "{count} gewählt",
    reset: "Änderungen dieser Rast zurücknehmen",
    resetDone: "Es gilt wieder, was du vor der Rast gewählt hattest.",
    ask: { spells: "Möchtest du deine vorbereiteten Zauber ändern?", choices: "Möchtest du etwas an deinen Wahlen ändern, zum Beispiel vorbereitete Zauber oder Waffen?", others: { spells: "Möchtest du die vorbereiteten Zauber ändern?", choices: "Möchtest du etwas an den Wahlen des Charakters ändern, zum Beispiel vorbereitete Zauber oder Waffen?" }, change: "Ändern", keep: "So lassen" },
    kept: "Gespeichert. Auf freien Plätzen bleiben bisherige Wahlen.",
    changesAny: "Beliebig viele Änderungen",
    changesLimited: "{used} von {limit} Änderungen",
    draft: "{picked} von {count} gewählt. Auf freien Plätzen bleibt eine bisherige Wahl, bis du eine neue triffst.",
    limitReached: "Keine weitere Änderung in dieser Rast",
    hint: "Dein DM und die Kampagne sehen die Wahlen, die auf dem Bogen gespeichert sind.",
  },
};
