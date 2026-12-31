/** German texts for items that belong to a quest, in the shop and the inventory (see ../de.ts). */
import type { texts as english } from '../en/questMarks';

export const texts: typeof english = {
  questMarks: {
    belongs: "Gehört zur Quest „{quest}“",
    sellAsk: "„{item}“ gehört zur Quest „{quest}“. Willst du das wirklich verkaufen?",
    sellAnyway: "Trotzdem dazulegen",
    dropAsk: "„{item}“ gehört zur Quest „{quest}“. Willst du das wirklich wegwerfen?",
    dropAnyway: "Trotzdem wegwerfen",
  },
};
