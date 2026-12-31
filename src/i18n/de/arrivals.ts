/** German texts of who comes into a fight in a later round (structure: ../en/arrivals.ts). */
import type { texts as english } from '../en/arrivals';

export const texts: typeof english = {
  arrivals: {
    title: "Kommt in Runde",
    earlier: "Eine Runde früher",
    later: "Eine Runde später",
    count: "Wie viele davon",
    fromDistance: "Aus Entfernung berechnen",
    distance: "Entfernung",
    closer: "Näher",
    further: "Weiter weg",
    speed: "Bewegungsrate",
    slower: "Langsamer",
    faster: "Schneller",
    dash: "Im Spurt {distance} je Runde, da in Runde {round}.",
    near: "So nah reicht eine Bewegung. Dann muss niemand später kommen.",
    announce: "Schon ankündigen",
    announceHint: "Aus: Spieler sehen sie erst kurz vor Runde {round}",
    charactersKnown: "Charaktere sind immer angekündigt.",
    comesLater: "Kommt später",
    comesLaterNamed: "{name} kommt später",
    fromStart: "Von Anfang an dabei",
    apply: "Übernehmen",
    bringNow: "Jetzt dazuholen",
    never: "Kommt nicht",
    when: "Ab wann dabei?",
    now: "Sofort",
    inRound: "In einer späteren Runde",
  },
};
