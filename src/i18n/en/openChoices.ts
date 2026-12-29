/** Texts of choices nobody has made yet, on the sheet and in the spellbook (see ../en.ts). Apart, because the pages of a fight show only the line of the spellbook. */
export const texts = {
  openChoices: {
    title: "Something on your sheet is still open",
    text: "You haven't chosen this yet, from creating the character or gaining a level. Until you do, it doesn't count on the sheet.",
    /** What a choice comes from and how much of it is made; `plain`: nothing names where it comes from */
    from: { one: "“{source}” lets you choose something here.", none: "“{source}” lets you choose {count}. You haven't chosen any yet.", some: "“{source}” lets you choose {count}. Chosen so far: {picked}." },
    plain: { one: "You can choose something here.", none: "You can choose {count} here. You haven't chosen any yet.", some: "You can choose {count} here. Chosen so far: {picked}." },
    choose: "Choose",
    chooseFor: "Choose {title}",
    prepareOne: "You can prepare one more spell.",
    prepareMore: "You can prepare {count} more spells.",
  },
};
