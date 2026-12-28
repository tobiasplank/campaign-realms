/**
 * Who has the table open right now (plan 07b): browsers with the table in
 * sight say so every few seconds, DM roles read the names. Kept only in the
 * memory of the server process and forgotten in less than a minute, as the
 * privacy policy says, also when nobody asks again; nothing is stored.
 */
import type { WindowLimiter } from '../planning/live';

export const VIEWER_BEAT_MS = 20_000;
/** Two beats may be late before somebody counts as gone */
const VIEWER_GONE_MS = 50_000;
/** Together with the time above it stays below a minute */
const SWEEP_MS = 5_000;

export class TableViewers {
  private readonly campaigns = new Map<string, Map<string, number>>();
  private timer: ReturnType<typeof setInterval> | null = null;

  /** The limiter remembers accounts too, so its window is as short and it is swept with the rest */
  constructor(private readonly limiter: WindowLimiter) {}

  allow(userId: string): boolean {
    this.keepSweeping();
    return this.limiter.allow(userId);
  }

  note(campaignId: string, userId: string): void {
    const viewers = this.campaigns.get(campaignId) ?? new Map<string, number>();
    viewers.set(userId, Date.now());
    this.campaigns.set(campaignId, viewers);
    this.keepSweeping();
  }

  /** Members who looked a moment ago */
  present(campaignId: string): string[] {
    this.forgetGone();
    return [...(this.campaigns.get(campaignId)?.keys() ?? [])];
  }

  /** Accounts it still remembers in any way */
  get remembered(): number {
    return this.limiter.size + [...this.campaigns.values()].reduce((sum, viewers) => sum + viewers.size, 0);
  }

  private forgetGone(): void {
    const now = Date.now();
    for (const [campaignId, viewers] of this.campaigns) {
      for (const [id, at] of viewers) if (now - at >= VIEWER_GONE_MS) viewers.delete(id);
      if (viewers.size === 0) this.campaigns.delete(campaignId);
    }
    this.limiter.prune(now);
  }

  /** Runs only while there is something to forget and never keeps the process alive */
  private keepSweeping(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.forgetGone();
      if (this.remembered > 0 || !this.timer) return;
      clearInterval(this.timer);
      this.timer = null;
    }, SWEEP_MS);
    this.timer.unref();
  }
}
