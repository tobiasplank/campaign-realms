/** German texts of the notice that a campaign key is missing (see ../de.ts). */
import type { texts as english } from '../en/keyNotice';

export const texts: typeof english = {
  keyNotice: {
    waiting: "Du wartest auf den Kampagnenschlüssel, deshalb fehlen in dieser Kampagne Inhalte. Er wird automatisch übergeben, sobald ein Mitglied, das ihn besitzt, die Kampagne öffnet.",
    broken: "Dein Schlüssel für diese Kampagne lässt sich hier nicht öffnen, deshalb fehlen Inhalte. Gelöscht wurde nichts. Lade die Seite neu. Hilft das nicht, melde es uns über „Fehler melden“.",
    held: "Dein Schlüssel für diese Kampagne lässt sich hier nicht öffnen, deshalb fehlen dir Inhalte. Verloren ist nichts: Jemand anderes in der Kampagne hat den Schlüssel noch und kann sie öffnen. Lade die Seite neu. Hilft das nicht, melde es uns über „Fehler melden“, wir helfen dir.",
    lost: "Den Schlüssel für diese Kampagne hat niemand mehr, deshalb fehlen Inhalte. Sie lassen sich wieder öffnen, wenn jemand zurückkommt, der ihn hatte. Hat die Person nur ihre DM-Rolle verloren, macht sie wieder zum DM.",
    gone: "Der alte Schlüssel für geheime Notizen ist mit dem Konto des früheren Owners gelöscht worden. Was damit verschlossen war, lässt sich nicht mehr öffnen. Lege einen neuen an, um wieder geheime Notizen zu schreiben.",
    restart: {
      open: "Mit neuem Schlüssel weitermachen",
      title: "Mit neuem Schlüssel weitermachen?",
      text: "Danach könnt ihr in dieser Kampagne wieder alles anlegen und lesen, was neu dazukommt.",
      closed: "Was mit dem alten Schlüssel verschlossen ist, bleibt verschlossen. Gelöscht wird nichts.",
      final: "Kommt später jemand mit dem alten Schlüssel zurück, öffnet das die alten Inhalte nicht mehr. Kannst du die Person noch erreichen, lade sie zuerst wieder ein. Ist sie noch dabei und hat nur ihre DM-Rolle verloren, mach sie zuerst wieder zum DM.",
      finalBroken: "Danach öffnet auch deine alte Kopie des Schlüssels die alten Inhalte nicht mehr, selbst wenn sie sich noch retten ließe. Melde es uns deshalb zuerst über „Fehler melden“ und warte auf eine Antwort.",
      confirm: "Neuen Schlüssel anlegen",
      cancel: "Abbrechen",
      failed: "Der neue Schlüssel konnte nicht angelegt werden. Bitte versuch es noch einmal.",
    },
  },
};
