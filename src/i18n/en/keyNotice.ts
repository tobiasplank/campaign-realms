/** English texts of the notice that a campaign key is missing (the typed source, see ../en.ts). */
export const texts = {
  keyNotice: {
    waiting: "You are waiting for the campaign key, so content is missing in this campaign. It is handed over automatically as soon as a member who holds it opens the campaign.",
    broken: "Your key for this campaign can't be opened here, so content is missing. Nothing was deleted. Reload the page. If that doesn't help, tell us with \"Report bug\".",
    lost: "Nobody holds the key to this campaign any more, so content is missing. It can be opened again when someone who had it comes back. If they only lost their DM role, make them a DM again.",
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
    onlyKey: {
      dm: "Careful: so far only {name} holds the key to the DM content of this campaign. Afterwards nobody can open it any more, not even you. Better: wait until {name} has opened the campaign again, then you receive the key by itself. If {name} becomes a DM again later, the content opens again.",
      campaign: "Careful: so far only {name} holds the key to this campaign. Afterwards nobody can open what is sealed with it any more, not even you. Better: wait until {name} has opened the campaign again, then you receive the key by itself. If {name} comes back in the same role later, the content opens again.",
      remove: "Remove anyway",
      change: "Change anyway",
      mine: "So far only you hold the key to the DM content of this campaign. If you leave now or give up your DM role, nobody can open it any more. Wait until another DM has set up their vault, then open the campaign once more. After that it works.",
    },
  },
};
