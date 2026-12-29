/**
 * Whether the server said no to a write (4xx). Otherwise it may be stored all
 * the same: the answer got lost, came too late or couldn't be read.
 */
export const wasRefused = (err: unknown): err is Error & { status: number } =>
  err instanceof Error && 'status' in err && typeof err.status === 'number' && err.status >= 400 && err.status < 500 && err.status !== 408;
