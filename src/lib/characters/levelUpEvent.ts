/**
 * The page's own signal that somebody pressed a level up button. On its own,
 * so the character sheet doesn't load what the celebration needs
 * (levelUpMoment.ts) before there is a level to celebrate.
 */
export const LEVEL_UP_EVENT = 'realm:level-up';
