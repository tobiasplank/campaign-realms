/** English texts of ammunition at a weapon: how much is left, shots and picking up (the typed source, see ../en.ts). */
export const texts = {
  ammunition: {
    noAmmo: "If you shoot anyway, nothing is taken.",
    shootAnyway: "Shoot anyway {bonus}",
    ammoFailed: "The ammunition was not taken from your inventory. Correct it there.",
    countsDown: "Count down by themselves when you shoot",
    ammoHalf: "If you search for a minute, you find half of them again.",
    ammoLeave: "Leave them",
    ammoCollectFailed: "The ammunition could not be picked up. Try again.",
    /** Ammunition by kind; `other` for the campaign's own */
    ammo: {
      arrows: { many: "{count} arrows", low: "Only {count} arrows left", last: "Only 1 arrow left", none: "No arrows", used: "One arrow used, {count} left.", usedLast: "The last arrow is used.", shot: "You have shot {count} arrows.", collect: "Pick up {count} arrows", collectOne: "Pick up 1 arrow", collected: "{count} arrows picked up.", collectedOne: "1 arrow picked up." },
      bolts: { many: "{count} bolts", low: "Only {count} bolts left", last: "Only 1 bolt left", none: "No bolts", used: "One bolt used, {count} left.", usedLast: "The last bolt is used.", shot: "You have shot {count} bolts.", collect: "Pick up {count} bolts", collectOne: "Pick up 1 bolt", collected: "{count} bolts picked up.", collectedOne: "1 bolt picked up." },
      needles: { many: "{count} needles", low: "Only {count} needles left", last: "Only 1 needle left", none: "No needles", used: "One needle used, {count} left.", usedLast: "The last needle is used.", shot: "You have shot {count} needles.", collect: "Pick up {count} needles", collectOne: "Pick up 1 needle", collected: "{count} needles picked up.", collectedOne: "1 needle picked up." },
      bullets: { many: "{count} bullets", low: "Only {count} bullets left", last: "Only 1 bullet left", none: "No bullets", used: "One bullet used, {count} left.", usedLast: "The last bullet is used.", shot: "You have shot {count} bullets.", collect: "Pick up {count} bullets", collectOne: "Pick up 1 bullet", collected: "{count} bullets picked up.", collectedOne: "1 bullet picked up." },
      other: { many: "{ammo}: {count}", low: "{ammo}: only {count} left", last: "{ammo}: only 1 left", none: "{ammo}: none left", used: "{ammo}: one used, {count} left.", usedLast: "{ammo}: the last one is used.", shot: "{ammo}: {count} shot.", collect: "Pick up {count}", collectOne: "Pick up 1", collected: "{ammo}: {count} picked up.", collectedOne: "{ammo}: 1 picked up." },
    },
  },
};
