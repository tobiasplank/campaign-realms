/** English texts of the dialog that hands a character over (the typed source, see ../en.ts). */
export const texts = {
  handover: {
    title: "Hand over to a member",
    text: "The character belongs to the player you choose at once. Their browser re-encrypts it with their keys the next time they open it. Inventory entries stay in its history.",
    recipient: "Who gets the character",
    playerOption: "{name} (player)",
    memberOption: "{name}",
    confirm: "Hand over",
    cancel: "Cancel",
    working: "Handing over...",
    handedOver: "{name} now owns the character.",
    failed: "The character could not be handed over.",
    keysChanged: "The keys of {name} changed since you last saw them. Compare their key fingerprint in the campaign before you hand them a character.",
    keysMissing: "{name} has no keys yet. They have to open the campaign once before you can hand them a character.",
    noMembers: "There is nobody else in this campaign yet.",
  },
};
