/** German texts of choices nobody has made yet, on the sheet and in the spellbook (see ../de.ts). Apart, because the pages of a fight show only the line of the spellbook. */
export const texts = {
  openChoices: {
    title: "Auf deinem Bogen ist noch etwas offen",
    text: "Das hast du beim Erstellen oder bei einem Stufenaufstieg noch nicht gewählt. Solange es fehlt, zählt es auf dem Bogen nicht mit.",
    textFix: "Hier passt noch etwas nicht zusammen.",
    textBoth: "Hier fehlt noch etwas oder passt nicht zusammen.",
    quoted: "„{name}“",
    /** Chosen in two places; `twiceFrom` names both */
    twice: "{names} hast du doppelt.",
    twiceFrom: "{names} hast du doppelt, durch „{source}“ und durch „{other}“.",
    otherInstead: "Hier kannst du stattdessen etwas anderes wählen.",
    notOffered: { one: "{names} steht hier nicht zur Wahl und zählt auf dem Bogen nicht.", several: "{names} stehen hier nicht zur Wahl und zählen auf dem Bogen nicht." },
    tooMany: "Du hast hier {picked} gewählt, erlaubt sind {count}. Was zu viel ist, zählt auf dem Bogen nicht.",
    /** What a choice comes from and how much of it is made; `plain`: nothing names where it comes from */
    from: { one: "Durch „{source}“ darfst du hier etwas wählen.", none: "Durch „{source}“ darfst du {count} wählen. Bisher hast du noch nichts gewählt.", some: "Durch „{source}“ darfst du {count} wählen. Bisher gewählt: {picked}." },
    plain: { one: "Hier darfst du etwas wählen.", none: "Hier darfst du {count} wählen. Bisher hast du noch nichts gewählt.", some: "Hier darfst du {count} wählen. Bisher gewählt: {picked}." },
    choose: "Wählen",
    chooseFor: "{title} wählen",
    change: "Ändern",
    changeFor: "{title} ändern",
    prepareOne: "Du kannst noch einen Zauber vorbereiten.",
    prepareMore: "Du kannst noch {count} Zauber vorbereiten.",
  },
};
