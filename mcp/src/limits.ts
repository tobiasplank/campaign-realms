/**
 * Hardening of the local MCP server (plan 20261215_plan_claude_mcp_server.md,
 * M6). The campaign server limits changes per row, quotas and sizes for
 * every client; inserts of new content count only toward the quota. These
 * limits add a brake for the assistant itself, so a model that loops
 * can't fill a campaign: a write budget per hour, and a session that
 * forgets its keys after a while without tool calls.
 */

/** Writes the assistant may make within one hour */
export const WRITES_PER_HOUR = 300;
export const HOUR_MS = 60 * 60 * 1000;
/** Without a tool call for this long, the session signs out and forgets its keys */
export const IDLE_MS = 60 * 60 * 1000;

export class BudgetError extends Error {}

/** Sliding window of writes; `take` reserves before anything is written */
export class WriteBudget {
  private stamps: number[] = [];

  constructor(
    private readonly limit = WRITES_PER_HOUR,
    private readonly windowMs = HOUR_MS,
    private readonly now: () => number = Date.now,
  ) {}

  left(): number {
    const since = this.now() - this.windowMs;
    this.stamps = this.stamps.filter((stamp) => stamp > since);
    return this.limit - this.stamps.length;
  }

  take(count: number): void {
    if (count < 1) return;
    const left = this.left();
    if (count > left) {
      const minutes = this.stamps.length ? Math.ceil((this.stamps[0] + this.windowMs - this.now()) / 60_000) : 0;
      throw new BudgetError(
        count > this.limit
          ? `This needs ${count} writes; the assistant makes at most ${this.limit} per hour. Split it into smaller parts.`
          : `The assistant made ${this.limit - left} writes in the last hour and may make ${left} more now; try again in about ${minutes} minutes or split the work.`,
      );
    }
    const stamp = this.now();
    for (let index = 0; index < count; index++) this.stamps.push(stamp);
  }
}

/**
 * The campaign server's address from REALM_URL: https only, except for a
 * server on this device (development). Only the origin is kept.
 */
export function serverUrl(raw: string): URL {
  const url = new URL(raw);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) throw new Error('REALM_URL must use https (http only for a server on this device).');
  if (url.username || url.password) throw new Error('REALM_URL must not contain credentials.');
  return new URL(url.origin);
}

const FRAME_OPEN = '<campaign-content>';
const FRAME_CLOSE = '</campaign-content>';

/**
 * Wraps text that members wrote (read results) in a frame the instructions
 * name as data. A frame tag inside the text is broken up, so no text can
 * close the frame early and speak outside it.
 */
export function framed(text: string): string {
  const safe = text.replace(/<\/?\s*campaign-content\s*>/gi, (tag) => tag.replace('<', '‹'));
  return `${FRAME_OPEN}\n${safe}\n${FRAME_CLOSE}`;
}
