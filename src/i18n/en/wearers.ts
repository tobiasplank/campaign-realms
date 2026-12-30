/** English texts of "Only for" and equipping from an item's details (the typed source, see ../en.ts). */
export const texts = {
  wearers: {
    /** Name of the rule in the short facts of an item */
    fact: "Fits only (house rule)",
    only: "Fits only: {who}",
    who: {
      named: "certain characters",
      fields: { species: "{names} (species)", classes: "{names} (class)", backgrounds: "{names} (background)", sizes: "{names} (size)" },
    },
    sheet: {
      equip: "Equip",
      equipped: "Equipped: {item}",
      locked: "It can still be carried, traded and sold.",
      worn: "It stays on. Once taken off, it can't be equipped again.",
      allowed: "Exception: this character may equip it all the same.",
      allow: "Allow for this character",
      revoke: "Take the exception back",
      allowDone: "This character may equip the item now.",
      revokeDone: "The exception no longer applies.",
      failed: "That couldn't be saved. Please try again.",
    },
    form: {
      toggle: "Only for certain wearers",
      toggleHint: "House rule: everyone can carry, trade and sell the item. Only those it fits can equip it.",
      species: "Species",
      classes: "Class",
      backgrounds: "Background",
      sizes: "Size",
      characters: "These characters always may",
      charactersHint: "Even when the rest doesn't fit. Players don't see the names.",
      everyone: "All",
      nobody: "Nobody extra",
      more: "Add more",
      search: "Search {field}",
      remove: "Remove {name}",
      noMatches: "Nothing found",
      gone: "Character no longer in the campaign",
      namesShown: "Players also read the names of your own species, classes and backgrounds here, even ones they don't know yet.",
      nothing: "Nothing chosen yet, so the item fits everyone.",
      all: "All of it has to fit. Within a field, one match is enough.",
    },
  },
};
