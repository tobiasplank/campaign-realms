/** Names this answer of a route, which may say 409 for other reasons too (a busy database) */
export const ALREADY_DECIDED = 'already_decided';

/**
 * Someone else answered a request first (another DM role, another tab, or
 * its player took it back). Views say so instead of a success or "try again".
 */
export class AlreadyDecidedError extends Error {}
