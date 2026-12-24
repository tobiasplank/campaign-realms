/** German texts of maps (see ../en/maps.ts). */
import type { texts as english } from '../en/maps';

export const texts: typeof english = {
  maps: {
    view: {
      label: "Karte: {title}",
      keys: "Pfeiltasten verschieben die Karte, Plus und Minus zoomen, 0 zeigt die ganze Karte. Die Tabulatortaste führt zu den Orten darauf.",
      zoom: "Ausschnitt der Karte",
      zoomIn: "Vergrößern",
      zoomOut: "Verkleinern",
      fit: "Ganze Karte zeigen",
      percent: "{percent} %",
      partMissing: "Ein Teil dieser Karte konnte nicht geladen werden. Lade die Seite neu, um es noch einmal zu versuchen.",
    },
  },
};
