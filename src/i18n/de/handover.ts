/** German texts of the dialog that hands a character over (see ../de.ts). */
import type { texts as english } from '../en/handover';

export const texts: typeof english = {
  handover: {
    title: "{name} übergeben",
    text: "Der Charakter gehört sofort dem Spieler, den du wählst. Sein Browser verschlüsselt ihn beim nächsten Öffnen mit seinen Schlüsseln neu. Inventar-Einträge bleiben im Verlauf.",
    recipient: "Wer spielt {name} weiter?",
    playerOption: "{name} (Spieler)",
    memberOption: "{name}",
    confirm: "Übergeben",
    confirmTo: "An {name} übergeben",
    cancel: "Abbrechen",
    working: "Wird übergeben...",
    handedOver: "{name} besitzt den Charakter jetzt.",
    failed: "Der Charakter konnte nicht übergeben werden.",
    keysChanged: "Die Schlüssel von {name} haben sich geändert, seit du sie zuletzt gesehen hast. Vergleiche den Schlüssel-Fingerabdruck in der Kampagne, bevor du der Person einen Charakter übergibst.",
    keysMissing: "{name} hat noch keine Schlüssel. Die Person muss die Kampagne einmal öffnen, bevor du ihr einen Charakter übergeben kannst.",
    noMembers: "In dieser Kampagne ist noch niemand außer dir.",
    invite: "Lade erst jemanden ein.",
    ready: "Bereit",
    noKeys: "Hat noch keine Schlüssel",
    changedKeys: "Schlüssel haben sich geändert",
    check: "Prüfen",
    checkOf: "Schlüssel von {name} prüfen",
    noKeysHint: "Wer noch keine Schlüssel hat, muss die Kampagne einmal öffnen.",
    changedKeysHint: "Haben sich Schlüssel geändert, vergleiche erst den Schlüssel-Fingerabdruck, bevor du den Charakter übergibst.",
    afterwards: "Danach",
  },
};
