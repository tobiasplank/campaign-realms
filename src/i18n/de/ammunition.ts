/** German texts of ammunition at a weapon (see ../de.ts). */
import type { texts as english } from '../en/ammunition';

export const texts: typeof english = {
  ammunition: {
    noAmmo: "Schießt du trotzdem, wird nichts abgezogen.",
    shootAnyway: "Trotzdem schießen {bonus}",
    ammoFailed: "Die Munition wurde nicht abgezogen. Trag sie im Inventar nach.",
    countsDown: "Zählen beim Schießen von selbst herunter",
    ammoHalf: "Suchst du eine Minute, findest du die Hälfte wieder.",
    ammoLeave: "Liegen lassen",
    ammoCollectFailed: "Die Munition konnte nicht eingesammelt werden. Versuch es noch einmal.",
    /** Munition je Art; `other` für eigene Munition der Kampagne */
    ammo: {
      arrows: { many: "{count} Pfeile", low: "Nur noch {count} Pfeile", last: "Nur noch 1 Pfeil", none: "Keine Pfeile", used: "Ein Pfeil verbraucht, noch {count}.", usedLast: "Der letzte Pfeil ist verbraucht.", shot: "Du hast {count} Pfeile verschossen.", collect: "{count} Pfeile einsammeln", collectOne: "1 Pfeil einsammeln", collected: "{count} Pfeile eingesammelt.", collectedOne: "1 Pfeil eingesammelt." },
      bolts: { many: "{count} Bolzen", low: "Nur noch {count} Bolzen", last: "Nur noch 1 Bolzen", none: "Keine Bolzen", used: "Ein Bolzen verbraucht, noch {count}.", usedLast: "Der letzte Bolzen ist verbraucht.", shot: "Du hast {count} Bolzen verschossen.", collect: "{count} Bolzen einsammeln", collectOne: "1 Bolzen einsammeln", collected: "{count} Bolzen eingesammelt.", collectedOne: "1 Bolzen eingesammelt." },
      needles: { many: "{count} Blasrohrpfeile", low: "Nur noch {count} Blasrohrpfeile", last: "Nur noch 1 Blasrohrpfeil", none: "Keine Blasrohrpfeile", used: "Ein Blasrohrpfeil verbraucht, noch {count}.", usedLast: "Der letzte Blasrohrpfeil ist verbraucht.", shot: "Du hast {count} Blasrohrpfeile verschossen.", collect: "{count} Blasrohrpfeile einsammeln", collectOne: "1 Blasrohrpfeil einsammeln", collected: "{count} Blasrohrpfeile eingesammelt.", collectedOne: "1 Blasrohrpfeil eingesammelt." },
      bullets: { many: "{count} Geschosse", low: "Nur noch {count} Geschosse", last: "Nur noch 1 Geschoss", none: "Keine Geschosse", used: "Ein Geschoss verbraucht, noch {count}.", usedLast: "Das letzte Geschoss ist verbraucht.", shot: "Du hast {count} Geschosse verschossen.", collect: "{count} Geschosse einsammeln", collectOne: "1 Geschoss einsammeln", collected: "{count} Geschosse eingesammelt.", collectedOne: "1 Geschoss eingesammelt." },
      other: { many: "{ammo}: {count}", low: "{ammo}: nur noch {count}", last: "{ammo}: nur noch 1", none: "{ammo}: nichts mehr da", used: "{ammo}: ein Stück verbraucht, noch {count}.", usedLast: "{ammo}: das letzte Stück ist verbraucht.", shot: "{ammo}: {count} verschossen.", collect: "{count} einsammeln", collectOne: "1 einsammeln", collected: "{ammo}: {count} eingesammelt.", collectedOne: "{ammo}: 1 eingesammelt." },
    },
  },
};
