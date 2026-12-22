/**
 * How many writes of outdated pages this server refused in the last 24 hours
 * (plan 20261221_plan_next_stage/01_versioning.md, phase 3), for the admin
 * console. Only counts per hour, never who or what; a restart begins at zero.
 */
const HOUR = 60 * 60 * 1000;
const HOURS = 24;

export class RefusalCounter {
  private readonly hours = new Map<number, number>();

  add(now: number): void {
    const hour = Math.floor(now / HOUR);
    this.hours.set(hour, (this.hours.get(hour) ?? 0) + 1);
    for (const old of this.hours.keys()) if (old <= hour - HOURS) this.hours.delete(old);
  }

  /** The running hour and the 23 before it */
  count(now: number): number {
    const hour = Math.floor(now / HOUR);
    return [...this.hours].reduce((sum, [at, count]) => (at > hour - HOURS ? sum + count : sum), 0);
  }
}

export const refusals = new RefusalCounter();
