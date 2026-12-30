/**
 * The event streams each account has open on this server process, so a ban
 * ends them at once (audit 2a, A2-F-3 and A2-A2-4) instead of when the tab
 * closes, and so an account opens only so many of a kind (eventStream.ts).
 * After a ban the browser reconnects and the middleware refuses it.
 * They also say who is online in a campaign and when somebody was last.
 */
import { createHash } from 'node:crypto';

/** `signals` are the change signals of a page, `live` the sealed packets of documents edited together */
export type StreamKind = 'signals' | 'live';

/** `replaced`: a newer stream of the account takes its place */
type Close = (reason?: 'replaced') => void;

interface OpenStream {
  kind: StreamKind;
  campaignId: string | null;
  signIn: string | null;
}

const open = new Map<string, Map<Close, OpenStream>>();

/** For each campaign, when an account's streams of it ended last; only since this server runs */
const left = new Map<string, Map<string, number>>();
const LEFT_KEPT_MS = 30 * 24 * 60 * 60_000;

function noteLeft(userId: string, campaignId: string): void {
  const times = left.get(campaignId) ?? new Map<string, number>();
  left.set(campaignId, times);
  for (const [id, at] of times) if (Date.now() - at > LEFT_KEPT_MS) times.delete(id);
  times.set(userId, Date.now());
}

/** What a stream keeps of the sign-in it was opened with: enough to know the same token again, not the token */
export const signInMark = (token: string): string => createHash('sha256').update(token).digest('base64url');

/** Remembers how to close a stream, the campaign it shows and the `signInMark` of its sign-in; returns the function that forgets it again */
export function trackStream(userId: string, close: Close, kind: StreamKind = 'signals', { campaignId = null, signIn = null }: { campaignId?: string | null; signIn?: string | null } = {}): () => void {
  const streams = open.get(userId) ?? new Map<Close, OpenStream>();
  streams.set(close, { kind, campaignId, signIn });
  open.set(userId, streams);
  return () => {
    if (campaignId !== null) noteLeft(userId, campaignId);
    streams.delete(close);
    if (streams.size === 0 && open.get(userId) === streams) open.delete(userId);
  };
}

/** How many streams of a kind an account has open */
export function countStreams(userId: string, kind: StreamKind): number {
  return [...(open.get(userId)?.values() ?? [])].filter((other) => other.kind === kind).length;
}

/** When each account had a page of the campaign open last, whichever page it was and whether in front or not: now while it is open */
export function lastOn(campaignId: string): Map<string, number> {
  const seen = new Map(left.get(campaignId));
  for (const [userId, streams] of open) if ([...streams.values()].some((stream) => stream.campaignId === campaignId)) seen.set(userId, Date.now());
  return seen;
}

/** Closes the stream of a kind an account opened first */
export function closeOldestStream(userId: string, kind: StreamKind): void {
  const oldest = [...(open.get(userId) ?? [])].find(([, other]) => other.kind === kind);
  oldest?.[0]('replaced');
}

/** Closes every stream of an account and returns how many there were */
export function closeStreamsOf(userId: string): number {
  const streams = [...(open.get(userId)?.keys() ?? [])];
  open.delete(userId);
  streams.forEach((close) => close());
  return streams.length;
}

/**
 * Closes the streams opened with this very token, for a sign-out while the
 * sign-in service can't say whose it is. Whoever sends the token held it, so
 * no other account's streams can be meant; an account id read from a token
 * nobody checked would allow that. Streams from before the token was last
 * renewed stay until their own sign-in runs out.
 */
export function closeStreamsWith(token: string): number {
  const mark = signInMark(token);
  const streams = [...open.values()].flatMap((account) => [...account].filter(([, { signIn }]) => signIn === mark).map(([close]) => close));
  streams.forEach((close) => close());
  return streams.length;
}
