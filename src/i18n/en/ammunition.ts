/** English texts of ammunition at a weapon: how much is left, shots and picking up (the typed source, see ../en.ts). */
export const texts = {
  ammunition: {
    noAmmo: "If you shoot anyway, nothing is taken.",
    shootAnyway: "Shoot anyway {bonus}",
    ammoFailed: "The ammunition was not taken from your inventory. Correct it there.",
    /** Ammunition by kind; `other` for the campaign's own */
    ammo: {
      arrows: { many: "{count} arrows", low: "Only {count} arrows left", last: "Only 1 arrow left", none: "No arrows", used: "One arrow used, {count} left.", usedLast: "The last arrow is used." },
      bolts: { many: "{count} bolts", low: "Only {count} bolts left", last: "Only 1 bolt left", none: "No bolts", used: "One bolt used, {count} left.", usedLast: "The last bolt is used." },
      needles: { many: "{count} needles", low: "Only {count} needles left", last: "Only 1 needle left", none: "No needles", used: "One needle used, {count} left.", usedLast: "The last needle is used." },
      bullets: { many: "{count} bullets", low: "Only {count} bullets left", last: "Only 1 bullet left", none: "No bullets", used: "One bullet used, {count} left.", usedLast: "The last bullet is used." },
      other: { many: "{ammo}: {count}", low: "{ammo}: only {count} left", last: "{ammo}: only 1 left", none: "{ammo}: none left", used: "{ammo}: one used, {count} left.", usedLast: "{ammo}: the last one is used." },
    },
  },
};
