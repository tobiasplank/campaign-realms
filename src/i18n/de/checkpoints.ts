/** German texts of the checkpoints of a character (see ../de.ts). */
import type { texts as english } from '../en/checkpoints';

export const texts: typeof english = {
  checkpoints: {
    heading: "Sicherungspunkte",
    character: "dem Charakter",
    intro: "Ein Sicherungspunkt hält den ganzen Charakter zu einem festen Moment fest: beim Fertigstellen, beim Beitritt zu einer Kampagne, vor jeder Änderung an Klasse, Spezies oder Auswahlen, vor jedem Level-up, bei jeder Freigabe, nach einer Übergabe, vor einer Wiederherstellung und wann immer du einen anlegst. Höchstens {max} bleiben erhalten; dabei fallen zuerst die Punkte vor kleinen Änderungen weg.",
    total: "{count} Sicherungspunkte belegen {size}.",
    empty: "Noch keine Sicherungspunkte. Der erste entsteht, wenn der Charakter fertiggestellt wird.",
    create: "Sicherungspunkt anlegen",
    created: "Sicherungspunkt angelegt.",
    unchanged: "Seit dem letzten Sicherungspunkt hat sich nichts geändert.",
    createFailed: "Der Sicherungspunkt konnte nicht angelegt werden.",
    reasons: {
      completed: "Charakter fertiggestellt",
      campaign_join: "Einer Kampagne beigetreten",
      level_up: "Vor einem Level-up",
      before_restore: "Vor einer Wiederherstellung",
      manual: "Von dir angelegt",
      before_change: "Vor einer Änderung",
      approved: "Freigegebener Stand",
      handover: "Nach einer Übergabe",
    },
    current: "Aktueller Stand",
    currentHint: "Dieser Sicherungspunkt entspricht dem aktuellen Stand.",
    all: "Alle Sicherungspunkte",
    restore: "Wiederherstellen",
    restoring: "Wird wiederhergestellt...",
    restored: "Sicherungspunkt wiederhergestellt. Der vorherige Stand ist als Sicherungspunkt erhalten.",
    restoreFailed: "Der Sicherungspunkt konnte nicht wiederhergestellt werden.",
    restoreHint: "Beim Wiederherstellen wird der aktuelle Stand zuerst als Sicherungspunkt gesichert; das aktuelle Porträt bleibt.",
    delete: "Löschen",
    deleteConfirm: "Wirklich löschen?",
    deleted: "Sicherungspunkt gelöscht.",
    deleteFailed: "Der Sicherungspunkt konnte nicht gelöscht werden.",
    unreadable: "Teile dieses Sicherungspunkts lassen sich nicht öffnen: Sie wurden mit einem Schlüssel gespeichert, den es nicht mehr gibt.",
  },
};
