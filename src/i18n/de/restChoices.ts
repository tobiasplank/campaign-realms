/** German texts of the choices after a rest (see ../de.ts). */
import type { texts as english } from '../en/restChoices';

export const texts: typeof english = {
  restChoices: {
    onlyAfterRest: { locked: "In dieser Kampagne änderst du vorbereitete Zauber nur nach einer Rast. Dein DM kann sie jederzeit anpassen.", open: "Du hast gerade gerastet und kannst deine vorbereiteten Zauber ändern.", learned: "Im Zauberbuch, aber gerade nicht vorbereitet: Wirken lassen sie sich so nicht, nur Rituale gehen auch ohne Vorbereitung." },
    title: "Nach der langen Rast",
    titleShort: "Nach der kurzen Rast",
    done: "Fertig",
    goOn: "So weiterspielen",
    resetDone: "Es gilt wieder, was du vor der Rast gewählt hattest.",
    ask: { cantrips: "Möchtest du einen Zaubertrick tauschen?", spells: "Möchtest du deine vorbereiteten Zauber ändern?", choices: "Möchtest du etwas an deinen Wahlen ändern, zum Beispiel vorbereitete Zauber oder Waffen?", others: { cantrips: "Möchtest du einen Zaubertrick des Charakters tauschen?", spells: "Möchtest du die vorbereiteten Zauber ändern?", choices: "Möchtest du etwas an den Wahlen des Charakters ändern, zum Beispiel vorbereitete Zauber oder Waffen?" }, change: "Ändern", keep: "So lassen" },
  },
};
