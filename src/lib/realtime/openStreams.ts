/**
 * The event streams each account has open on this server process, so a ban
 * ends them at once (audit 2a, A2-F-3 and A2-A2-4) instead of when the tab
 * closes. The browser then reconnects and the middleware refuses it.
 */
const open = new Map<string, Set<() => void>>();

/** Remembers how to close a stream; returns the function that forgets it again */
export function trackStream(userId: string, close: () => void): () => void {
  const streams = open.get(userId) ?? new Set();
  streams.add(close);
  open.set(userId, streams);
  return () => {
    streams.delete(close);
    if (streams.size === 0 && open.get(userId) === streams) open.delete(userId);
  };
}

/** Closes every stream of an account and returns how many there were */
export function closeStreamsOf(userId: string): number {
  const streams = [...(open.get(userId) ?? [])];
  open.delete(userId);
  streams.forEach((close) => close());
  return streams.length;
}
