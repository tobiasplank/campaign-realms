/**
 * Stores a planning entry whose text was written together with others. The
 * save replaces only a stored version whose text the shared document holds
 * (livePresence.ts); any other one is a conflict, as for a form of its own.
 */
import type { PlanDoc } from './doc';
import type { PlanEntryPayload } from './entry';
import type { OpenPlanEntry } from './store';

/** What the form asks the shared document while it saves */
export interface LiveSession {
  /** Brings the others to the same text; `waiting`: they lack changes of this page, saving now would let them store over these */
  settle: () => Promise<'ready' | 'waiting'>;
  /** The newest stored version whose text the document holds */
  knows: () => number;
  /** Whether the document holds that version; waits a moment for whoever stored it to say so */
  hears: (revision: number) => Promise<boolean>;
  /** Tells the others that the document's text is stored under this version */
  saved: (revision: number) => Promise<void>;
}

/** Texts of the stored versions this page has seen, so a version that only changed a check mark is no conflict */
export class SeenTexts {
  private readonly texts = new Map<number, string>();
  note(entry: OpenPlanEntry): void {
    this.texts.set(entry.handle.revision, textOf(entry.payload.doc));
  }
  /** Whether a version up to `revision` had this text */
  had(doc: PlanDoc, revision: number): boolean {
    const text = textOf(doc);
    return [...this.texts].some(([seen, stored]) => seen <= revision && stored === text);
  }
}

/** The same text gives the same string, whatever the order of the keys */
export const textOf = (doc: unknown): string =>
  JSON.stringify(doc, (_, value: unknown) => (value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) : value));

interface LiveSave {
  payload: PlanEntryPayload;
  entry: OpenPlanEntry;
  live: LiveSession;
  seen: SeenTexts;
  /** Throws `isConflict` errors when the stored version is another one than `previous` */
  save: (payload: PlanEntryPayload, previous: OpenPlanEntry) => Promise<OpenPlanEntry>;
  /** The entry as it is stored now */
  fresh: () => Promise<OpenPlanEntry | undefined>;
  isConflict: (err: unknown) => boolean;
}

export async function saveLive({ payload, entry, live, seen, save, fresh, isConflict }: LiveSave): Promise<OpenPlanEntry> {
  // The page may have opened a newer version than the document it joined holds: that one must not go unseen
  const previous = { ...entry, handle: { ...entry.handle, revision: Math.min(entry.handle.revision, live.knows()) } };
  try {
    return await save(payload, previous);
  } catch (err) {
    if (!isConflict(err)) throw err;
    const stored = await fresh();
    if (!stored) throw err;
    const { doc, done, played } = stored.payload;
    const holds = textOf(doc) === textOf(payload.doc) || seen.had(doc, live.knows()) || (await live.hears(stored.handle.revision));
    if (!holds) throw err;
    // Check marks are not part of the form
    return save({ ...payload, done, played }, stored);
  }
}
