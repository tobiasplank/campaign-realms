/** German texts of the dice stream of a campaign (see ../de.ts). */
import type { texts as english } from '../en/rollStream';

export const texts: typeof english = {
  rollStream: {
    title: "Würfel-Stream",
    text: "Würfe für Charaktere dieser Kampagne, sichtbar für alle Mitglieder.",
    empty: "Noch keine Würfe. Würfe auf Charakterbögen und gewirkte Zauber erscheinen hier.",
    loadFailed: "Der Würfel-Stream konnte nicht geladen werden.",
    sendFailed: "Der Wurf zählt, konnte aber nicht im Würfel-Stream der Kampagne geteilt werden.",
    unnamedCharacter: "einen neuen Charakter",
    diceLabel: "Würfel {dice}, gestrichen {dropped}",
    scoresLabel: "Attributswerte",
    showDice: "Einzelwürfe zeigen",
    hideDice: "Einzelwürfe ausblenden",
    occasions: {
      "ability-scores": "Attributswerte",
      fails: "{label} misslingt automatisch",
      "starting-hit-points": "Trefferpunkte bis Stufe {level}",
      "hit-points": "Trefferpunkte für Stufe {level}",
      cast: "Wirkt {spell} (Grad {level})",
      castCantrip: "Wirkt {spell}",
      repair: "Repariert {item} von {character} mit {spell}",
      repairBy: "{caster} repariert {item} von {character} mit {spell}",
    },
  },
};
