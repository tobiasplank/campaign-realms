/** German texts for items that belong to a quest, in the shop and the inventory (see ../de.ts). */
import type { texts as english } from '../en/questMarks';

export const texts: typeof english = {
  questMarks: {
    belongs: "Gehört zur Quest „{quest}“",
    needed: "Wird für die Quest „{quest}“ benötigt",
    sellAsk: "„{item}“ gehört zur Quest „{quest}“. Willst du das wirklich verkaufen?",
    sellNeeded: "„{item}“ wird für die Quest „{quest}“ benötigt. Willst du das wirklich verkaufen?",
    sellAnyway: "Trotzdem dazulegen",
    dropAsk: "„{item}“ gehört zur Quest „{quest}“. Willst du das wirklich wegwerfen?",
    dropNeeded: "„{item}“ wird für die Quest „{quest}“ benötigt. Willst du das wirklich wegwerfen?",
    dropAnyway: "Trotzdem wegwerfen",
  },
};
