/**
 * Someone else answered a request first (another DM role, another tab, or
 * its player took it back). Views say so instead of a success or "try again".
 */
export class AlreadyDecidedError extends Error {
  constructor() {
    super('already decided');
    this.name = 'AlreadyDecidedError';
  }
}
