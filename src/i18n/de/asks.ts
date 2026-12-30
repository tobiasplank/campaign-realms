/** German texts of what waits for the member on any campaign page (see ../de.ts). */
import type { texts as english } from '../en/asks';

export const texts: typeof english = {
  asks: {
    roll: "Der DM bittet dich um einen Wurf: {roll}.",
    rollFor: "Der DM bittet {character} um einen Wurf: {roll}.",
    rollTitleFor: "Der DM bittet {character} um einen Wurf",
    rollNow: "Würfeln",
    rollGone: "Dieser Wurf ist schon erledigt oder wird nicht mehr verlangt.",
    rollFailed: "Das hat nicht geklappt. Versuch es noch einmal.",
    rollOnSheet: "Der DM bittet dich um einen Wurf. Du kannst ihn in deinem Bogen machen.",
    rollOnSheetFor: "Der DM bittet {character} um einen Wurf. Du kannst ihn im Bogen machen.",
    openSheet: "Bogen öffnen",
    trade: "{partner} bietet dir einen Tausch an.",
    tradeFor: "{partner} bietet {character} einen Tausch an.",
    tradeAnswer: "{partner} wartet in eurem Tausch auf dich.",
    tradeAnswerFor: "{partner} wartet in einem Tausch auf {character}.",
    gift: "{partner} möchte dir etwas schenken.",
    giftFor: "{partner} möchte {character} etwas schenken.",
    repair: "{partner} möchte dir einen Gegenstand reparieren.",
    repairFor: "{partner} möchte {character} einen Gegenstand reparieren.",
    someone: "Jemand",
    view: "Ansehen",
    open: "Öffnen",
  },
};
