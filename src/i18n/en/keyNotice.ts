/** English texts of the notice that a campaign key is missing (the typed source, see ../en.ts). */
export const texts = {
  keyNotice: {
    waiting: "You are waiting for the campaign key, so content is missing in this campaign. It is handed over automatically as soon as a member who holds it opens the campaign.",
    broken: "Your key for this campaign can't be opened here, so content is missing. Nothing was deleted. Reload the page. If that doesn't help, tell us with \"Report bug\".",
    held: "Your key for this campaign can't be opened here, so you are missing content. Nothing is lost: someone else in the campaign still has the key and can open it. Reload the page. If that doesn't help, tell us with \"Report bug\" and we will help you.",
    lost: "Nobody holds the key to this campaign any more, so content is missing. It can be opened again when someone who had it comes back. If they only lost their DM role, make them a DM again.",
    gone: "The old key for secret notes was deleted with the account of the former owner. What it sealed can't be opened any more. Create a new one to write secret notes again.",
    restart: {
      open: "Go on with a new key",
      title: "Go on with a new key?",
      text: "Afterwards you can add and read everything new in this campaign again.",
      closed: "What the old key sealed stays closed. Nothing is deleted.",
      final: "If someone with the old key comes back later, that no longer opens the old content. If you can still reach them, invite them again first. If they are still here and only lost their DM role, make them a DM again first.",
      finalBroken: "Afterwards your old copy of the key no longer opens the old content either, even if it could still be saved. So tell us first with \"Report bug\" and wait for an answer.",
      confirm: "Create a new key",
      cancel: "Cancel",
      failed: "The new key could not be created. Please try again.",
    },
  },
};
