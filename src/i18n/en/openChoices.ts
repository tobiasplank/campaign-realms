/** Texts of choices nobody has made yet, on the sheet and in the spellbook (see ../en.ts). Apart, because the pages of a fight show only the line of the spellbook. */
export const texts = {
  openChoices: {
    title: "Something on your sheet is still open",
    text: "You haven't chosen this yet, from creating the character or gaining a level. Until you do, it doesn't count on the sheet.",
    textFix: "Something here doesn't fit together yet.",
    textBoth: "Something here is still missing or doesn't fit together.",
    quoted: "“{name}”",
    /** Chosen in two places; `twiceFrom` names both */
    twice: "You have {names} twice.",
    twiceFrom: "You have {names} twice, from “{source}” and from “{other}”.",
    otherInstead: "You can choose something else here instead.",
    notOffered: { one: "{names} is not offered here and doesn't count on the sheet.", several: "{names} are not offered here and don't count on the sheet." },
    tooMany: "You have chosen {picked} here, {count} are allowed. What is too much doesn't count on the sheet.",
    /** What a choice comes from and how much of it is made; `plain`: nothing names where it comes from */
    from: { one: "“{source}” lets you choose something here.", none: "“{source}” lets you choose {count}. You haven't chosen any yet.", some: "“{source}” lets you choose {count}. Chosen so far: {picked}." },
    plain: { one: "You can choose something here.", none: "You can choose {count} here. You haven't chosen any yet.", some: "You can choose {count} here. Chosen so far: {picked}." },
    choose: "Choose",
    chooseFor: "Choose {title}",
    change: "Change",
    changeFor: "Change {title}",
    prepareOne: "You can prepare one more spell.",
    prepareMore: "You can prepare {count} more spells.",
  },
};
