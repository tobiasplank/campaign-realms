/**
 * The runs that re-encrypt characters on a page (RekeyNotice.tsx): one per
 * character, also under React's double effects, and one reload once all of
 * them have ended. A reload in between would cut off the others, which then
 * say that they failed.
 */
export class RekeyRuns {
  private readonly started = new Set<string>();
  private open = 0;
  private changed = false;

  constructor(private readonly reload: () => void) {}

  has(id: string): boolean {
    return this.started.has(id);
  }

  /** Throws what the run throws; then the character may be tried again on this page */
  async run(id: string, work: () => Promise<unknown>): Promise<void> {
    this.started.add(id);
    this.open += 1;
    try {
      await work();
      this.changed = true;
    } catch (err) {
      this.started.delete(id);
      throw err;
    } finally {
      this.open -= 1;
      if (this.open === 0 && this.changed) this.reload();
    }
  }
}
