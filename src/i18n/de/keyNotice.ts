/** German texts of the notice that a campaign key is missing (see ../de.ts). */
import type { texts as english } from '../en/keyNotice';

export const texts: typeof english = {
  keyNotice: {
    waiting: "Du wartest auf den Kampagnenschlüssel, deshalb fehlen in dieser Kampagne Inhalte. Er wird automatisch übergeben, sobald ein Mitglied, das ihn besitzt, die Kampagne öffnet.",
    broken: "Dein Schlüssel für diese Kampagne lässt sich hier nicht öffnen, deshalb fehlen Inhalte. Gelöscht wurde nichts. Lade die Seite neu. Hilft das nicht, melde es uns über „Fehler melden“.",
    lost: "Den Schlüssel für diese Kampagne hat niemand mehr, deshalb fehlen Inhalte. Kommt ein Mitglied zurück, das ihn hatte, lassen sie sich wieder öffnen.",
    restart: {
      open: "Mit neuem Schlüssel weitermachen",
      title: "Mit neuem Schlüssel weitermachen?",
      text: "Danach könnt ihr in dieser Kampagne wieder alles anlegen und lesen, was neu dazukommt.",
      closed: "Was mit dem alten Schlüssel verschlossen ist, bleibt verschlossen. Gelöscht wird nichts.",
      final: "Kommt später jemand mit dem alten Schlüssel zurück, öffnet das die alten Inhalte nicht mehr. Kannst du die Person noch erreichen, lade sie zuerst wieder ein.",
      confirm: "Neuen Schlüssel anlegen",
      cancel: "Abbrechen",
      failed: "Der neue Schlüssel konnte nicht angelegt werden. Bitte versuch es noch einmal.",
    },
  },
};
