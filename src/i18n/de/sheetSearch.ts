/** German texts of the search on the character sheet. */
import type { texts as english } from '../en/sheetSearch';

export const texts: typeof english = {
  sheetSearch: {
    label: "Charakterbogen durchsuchen",
    placeholder: "Diesen Bogen durchsuchen (Strg+F)",
    placeholderTouch: "Bogen durchsuchen",
    close: "Suche schließen",
    clear: "Suche leeren",
    results: "{count} Treffer",
    none: "Auf diesem Bogen passt nichts zu „{query}“.",
  },
};
