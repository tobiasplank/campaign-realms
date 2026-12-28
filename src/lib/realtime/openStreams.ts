/**
 * The event streams each account has open on this server process, so a ban
 * ends them at once (audit 2a, A2-F-3 and A2-A2-4) instead of when the tab
 * closes, and so an account opens only so many of a kind (eventStream.ts).
 * After a ban the browser reconnects and the middleware refuses it.
 */
/** `signals` are the change signals of a page, `live` the sealed packets of documents edited together */
export type StreamKind = 'signals' | 'live';

/** `replaced`: a newer stream of the account takes its place */
type Close = (reason?: 'replaced') => void;

const open = new Map<string, Map<Close, StreamKind>>();

/** Remembers how to close a stream; returns the function that forgets it again */
export function trackStream(userId: string, close: Close, kind: StreamKind = 'signals'): () => void {
  const streams = open.get(userId) ?? new Map<Close, StreamKind>();
  streams.set(close, kind);
  open.set(userId, streams);
  return () => {
    streams.delete(close);
    if (streams.size === 0 && open.get(userId) === streams) open.delete(userId);
  };
}

/** How many streams of a kind an account has open */
export function countStreams(userId: string, kind: StreamKind): number {
  return [...(open.get(userId)?.values() ?? [])].filter((other) => other === kind).length;
}

/** Closes the stream of a kind an account opened first */
export function closeOldestStream(userId: string, kind: StreamKind): void {
  const oldest = [...(open.get(userId) ?? [])].find(([, other]) => other === kind);
  oldest?.[0]('replaced');
}

/** Closes every stream of an account and returns how many there were */
export function closeStreamsOf(userId: string): number {
  const streams = [...(open.get(userId)?.keys() ?? [])];
  open.delete(userId);
  streams.forEach((close) => close());
  return streams.length;
}
