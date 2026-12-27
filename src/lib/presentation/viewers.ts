/**
 * Who has the table open right now (plan 07b): browsers with the table in
 * sight say so every few seconds, DM roles read the names. Kept only in the
 * memory of the server process and forgotten after a minute; nothing is stored.
 */
export const VIEWER_BEAT_MS = 20_000;
/** Two beats may be late before somebody counts as gone */
const VIEWER_GONE_MS = 50_000;

export class TableViewers {
  private readonly campaigns = new Map<string, Map<string, number>>();

  note(campaignId: string, userId: string, now = Date.now()): void {
    const viewers = this.campaigns.get(campaignId) ?? new Map<string, number>();
    viewers.set(userId, now);
    this.campaigns.set(campaignId, viewers);
    if (this.campaigns.size > 1000) for (const id of [...this.campaigns.keys()]) this.present(id, now);
  }

  /** Members who looked a moment ago */
  present(campaignId: string, now = Date.now()): string[] {
    const viewers = this.campaigns.get(campaignId);
    if (!viewers) return [];
    for (const [id, at] of viewers) if (now - at > VIEWER_GONE_MS) viewers.delete(id);
    if (viewers.size === 0) this.campaigns.delete(campaignId);
    return [...viewers.keys()];
  }
}
