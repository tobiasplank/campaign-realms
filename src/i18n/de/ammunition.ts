/** German texts of ammunition at a weapon (see ../de.ts). */
import type { texts as english } from '../en/ammunition';

export const texts: typeof english = {
  ammunition: {
    noAmmo: "Schießt du trotzdem, wird nichts abgezogen.",
    shootAnyway: "Trotzdem schießen {bonus}",
    ammoFailed: "Die Munition wurde nicht abgezogen. Trag sie im Inventar nach.",
    /** Munition je Art; `other` für eigene Munition der Kampagne */
    ammo: {
      arrows: { many: "{count} Pfeile", low: "Nur noch {count} Pfeile", last: "Nur noch 1 Pfeil", none: "Keine Pfeile", used: "Ein Pfeil verbraucht, noch {count}.", usedLast: "Der letzte Pfeil ist verbraucht." },
      bolts: { many: "{count} Bolzen", low: "Nur noch {count} Bolzen", last: "Nur noch 1 Bolzen", none: "Keine Bolzen", used: "Ein Bolzen verbraucht, noch {count}.", usedLast: "Der letzte Bolzen ist verbraucht." },
      needles: { many: "{count} Blasrohrpfeile", low: "Nur noch {count} Blasrohrpfeile", last: "Nur noch 1 Blasrohrpfeil", none: "Keine Blasrohrpfeile", used: "Ein Blasrohrpfeil verbraucht, noch {count}.", usedLast: "Der letzte Blasrohrpfeil ist verbraucht." },
      bullets: { many: "{count} Geschosse", low: "Nur noch {count} Geschosse", last: "Nur noch 1 Geschoss", none: "Keine Geschosse", used: "Ein Geschoss verbraucht, noch {count}.", usedLast: "Das letzte Geschoss ist verbraucht." },
      other: { many: "{ammo}: {count}", low: "{ammo}: nur noch {count}", last: "{ammo}: nur noch 1", none: "{ammo}: nichts mehr da", used: "{ammo}: ein Stück verbraucht, noch {count}.", usedLast: "{ammo}: das letzte Stück ist verbraucht." },
    },
  },
};
