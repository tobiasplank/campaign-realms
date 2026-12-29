/** German texts of the dialog that hands a character over (see ../de.ts). */
import type { texts as english } from '../en/handover';

export const texts: typeof english = {
  handover: {
    title: "An ein Mitglied übergeben",
    text: "Der Charakter gehört sofort dem Spieler, den du wählst. Sein Browser verschlüsselt ihn beim nächsten Öffnen mit seinen Schlüsseln neu. Inventar-Einträge bleiben im Verlauf.",
    recipient: "Wer bekommt den Charakter",
    playerOption: "{name} (Spieler)",
    memberOption: "{name}",
    confirm: "Übergeben",
    cancel: "Abbrechen",
    working: "Wird übergeben...",
    handedOver: "{name} besitzt den Charakter jetzt.",
    failed: "Der Charakter konnte nicht übergeben werden.",
    keysChanged: "Die Schlüssel von {name} haben sich geändert, seit du sie zuletzt gesehen hast. Vergleiche den Schlüssel-Fingerabdruck in der Kampagne, bevor du der Person einen Charakter übergibst.",
    keysMissing: "{name} hat noch keine Schlüssel. Die Person muss die Kampagne einmal öffnen, bevor du ihr einen Charakter übergeben kannst.",
    noMembers: "In dieser Kampagne ist noch niemand außer dir.",
  },
};
