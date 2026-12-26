/** German texts of the notice that a campaign key is missing (see ../de.ts). */
import type { texts as english } from '../en/keyNotice';

export const texts: typeof english = {
  keyNotice: {
    waiting: "Du wartest auf den Kampagnenschlüssel, deshalb fehlen in dieser Kampagne Inhalte. Er wird automatisch übergeben, sobald ein Mitglied, das ihn besitzt, die Kampagne öffnet.",
    broken: "Dein Schlüssel für diese Kampagne lässt sich hier nicht öffnen, deshalb fehlen Inhalte. Gelöscht wurde nichts. Lade die Seite neu. Hilft das nicht, melde es uns über „Fehler melden“.",
  },
};
