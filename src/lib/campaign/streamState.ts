/**
 * What a list of the cockpit and the stream board knows (plan
 * 20261215_plan_play_streams_and_casting.md, phase P5). A load that failed
 * never takes away what is there already: only a list that never came is
 * replaced by a message.
 */
export interface StreamState<T> {
  /** Null until it loaded once */
  list: T[] | null;
  /** The last load failed; the page tries again by itself */
  failed: boolean;
}

export const NOT_LOADED: StreamState<never> = { list: null, failed: false };

export const afterLoad = <T>(before: StreamState<T>, result: PromiseSettledResult<T[]>): StreamState<T> =>
  result.status === 'fulfilled' ? { list: result.value, failed: false } : { list: before.list, failed: true };

export type StreamView = 'entries' | 'loading' | 'failed';

export const streamView = ({ list, failed }: StreamState<unknown>): StreamView => (list ? 'entries' : failed ? 'failed' : 'loading');
