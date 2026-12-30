/** German texts of the dialog that hands a character over (see ../de.ts). */
import type { texts as english } from '../en/handover';

export const texts: typeof english = {
  handover: {
    title: "{name} weitergeben",
    text: "Wer spielt den Charakter danach?",
    recipient: "Wer bekommt den Charakter",
    belongs: "Der Charakter gehört danach einem anderen Mitglied, sobald du bestätigst. Im Browser dieses Mitglieds wird er beim nächsten Öffnen mit dessen Schlüsseln neu verschlüsselt. Inventar-Einträge bleiben im Verlauf.",
    confirm: "An {name} übergeben",
    reserve: "In Reserve",
    reserveHint: "Für einen späteren Spieler. Zählt nicht zum Limit.",
    confirmReserve: "In Reserve verschieben",
    unreserve: "Aus der Reserve nehmen",
    unreserveHint: "Der Charakter ist wieder dein eigener im Spiel.",
    toNpc: "In NPC umwandeln",
    toNpcHint: "Wechselt für immer zu den NPCs.",
    cancel: "Abbrechen",
    handedOver: "{name} besitzt den Charakter jetzt.",
    failed: "Der Charakter konnte nicht übergeben werden.",
    keysChanged: "Die Schlüssel von {name} haben sich geändert, seit du sie zuletzt gesehen hast. Vergleiche den Schlüssel-Fingerabdruck in der Kampagne, bevor du der Person einen Charakter übergibst.",
    keysMissing: "{name} hat noch keine Schlüssel. Die Person muss die Kampagne einmal öffnen, bevor du ihr einen Charakter übergeben kannst.",
  },
};
