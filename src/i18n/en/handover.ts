/** English texts of the dialog that hands a character over (the typed source, see ../en.ts). */
export const texts = {
  handover: {
    title: "Pass {name} on",
    text: "Who plays the character afterwards?",
    recipient: "Who gets the character",
    belongs: "The character belongs to another member as soon as you confirm. That member's browser re-encrypts it with their keys the next time they open it. Inventory entries stay in its history.",
    confirm: "Hand over to {name}",
    reserve: "In reserve",
    reserveHint: "For a later player. Doesn't count toward the limit.",
    confirmReserve: "Move to the reserve",
    unreserve: "Take out of the reserve",
    unreserveHint: "The character is your own in play again.",
    toNpc: "Turn into an NPC",
    toNpcHint: "Moves to the NPCs for good.",
    cancel: "Cancel",
    handedOver: "{name} now owns the character.",
    failed: "The character could not be handed over.",
    keysChanged: "The keys of {name} changed since you last saw them. Compare their key fingerprint in the campaign before you hand them a character.",
    keysMissing: "{name} has no keys yet. They have to open the campaign once before you can hand them a character.",
  },
};
