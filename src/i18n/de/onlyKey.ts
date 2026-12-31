/** German texts for a key only one member holds: what is lost when they go (see ../de.ts). */
import type { texts as english } from '../en/onlyKey';

export const texts: typeof english = {
  onlyKey: {
    title: "Vorsicht",
    dm: "Bisher hat nur {name} den Schlüssel für die DM-Inhalte dieser Kampagne. Danach kann sie niemand mehr öffnen, auch du nicht. Besser: Warte, bis {name} die Kampagne wieder geöffnet hat, dann bekommst du den Schlüssel von selbst. Wird {name} später wieder DM, lassen sich die Inhalte wieder öffnen.",
    campaign: "Bisher hat nur {name} den Schlüssel für diese Kampagne. Danach kann niemand mehr öffnen, was damit verschlossen ist, auch du nicht. Besser: Warte, bis {name} die Kampagne wieder geöffnet hat, dann bekommst du den Schlüssel von selbst. Kommt {name} später in derselben Rolle zurück, lassen sich die Inhalte wieder öffnen.",
    remove: "Trotzdem entfernen",
    change: "Trotzdem ändern",
    mine: "Bisher hast nur du den Schlüssel für die DM-Inhalte dieser Kampagne. Gehst du jetzt oder gibst deine DM-Rolle ab, kann sie niemand mehr öffnen. Warte, bis ein anderer DM seinen Tresor eingerichtet hat, und öffne die Kampagne dann noch einmal. Danach geht es.",
  },
};
