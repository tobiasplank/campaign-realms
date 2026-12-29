/**
 * Sends the packets of a document edited together, one after another, and
 * makes good for one that did not arrive (rate limit, a short gap in the
 * network): nothing that came later would mean anything to the others
 * without it, so after a moment the whole document goes out instead.
 */
import type { LiveType } from '../realtime/live';

/** `later`: worth another try soon. `down`: the relay doesn't work right now. `refused`: another try would end the same way */
export type Posted = 'sent' | 'later' | 'down' | 'refused';

export function postedAs(status: number): Posted {
  if (status >= 200 && status < 300) return 'sent';
  if (status === 503) return 'down';
  return status === 429 || status === 408 || status >= 500 ? 'later' : 'refused';
}

type Sendable = Exclude<LiveType, 'bye'>;

interface Options {
  /** Seals and posts one packet; an error counts as `later` */
  post: (type: Sendable, bytes: Uint8Array) => Promise<Posted>;
  /** The question for what the others have and this page lacks */
  question: () => Uint8Array;
  /** The whole document; null while the page has none yet */
  whole: () => Uint8Array | null;
  /** Who writes here and which stored version the text holds (livePresence.ts) */
  presence: () => Uint8Array;
  /** Whether the relay takes packets, told when it changes */
  onReachable: (reachable: boolean) => void;
}

const RETRY_FIRST_MS = 1000;
const RETRY_MAX_MS = 15_000;

export function createOutbox({ post, question, whole, presence, onReachable }: Options) {
  let chain: Promise<void> = Promise.resolve();
  /** What the last packets came to; `sent` means the others have everything */
  let state: Posted = 'sent';
  let ask = false;
  let reachable = true;
  let tries = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  const attempt = async (type: Sendable, bytes: Uint8Array): Promise<Posted> => {
    const posted = await post(type, bytes).catch((): Posted => 'later');
    const reaches = posted === 'sent' || posted === 'later';
    if (!stopped && reaches !== reachable) onReachable((reachable = reaches));
    return posted;
  };
  const schedule = () => {
    clearTimeout(timer);
    if (stopped || state === 'sent' || state === 'refused') return;
    timer = setTimeout(catchUp, Math.min(RETRY_MAX_MS, RETRY_FIRST_MS * 2 ** tries++));
  };
  const catchUp = () => {
    clearTimeout(timer);
    chain = chain.then(async () => {
      if (stopped || state === 'sent') return;
      let posted: Posted = 'sent';
      if (ask) {
        posted = await attempt('hello', question());
        ask = posted !== 'sent';
      }
      const document = whole();
      // First, so the others know whose text follows
      if (posted === 'sent' && document) posted = await attempt('awareness', presence());
      if (posted === 'sent' && document) posted = await attempt('sync', document);
      state = posted;
      if (state === 'sent') tries = 0;
      schedule();
    });
  };

  return {
    /** `must`: a cursor packet the others have to get, too */
    send(type: Sendable, bytes: Uint8Array, must = type !== 'awareness'): void {
      chain = chain.then(async () => {
        if (stopped) return;
        // The whole document follows and holds this change too
        if (state === 'sent') {
          const posted = await attempt(type, bytes);
          // A cursor is sent again anyway
          if (posted === 'sent' || !must) return;
          state = posted;
          schedule();
        }
        if (type === 'hello') ask = true;
      });
    },
    /** The page is connected again: what was refused or waits is tried anew */
    again(): void {
      if (state === 'sent') return;
      tries = 0;
      catchUp();
    },
    /** Tries once more what is missing and tells whether everything arrived */
    async settled(): Promise<Posted> {
      if (state === 'later' || state === 'down') catchUp();
      await chain;
      return state;
    },
    /** Resolves when everything sent so far is out */
    idle: (): Promise<void> => chain,
    stop(): void {
      stopped = true;
      clearTimeout(timer);
    },
  };
}
