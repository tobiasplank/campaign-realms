/**
 * Error that carries a message the server already localized (audit fix plan WP-10, F-A6-7).
 * Browser code shows `err.message` only for this class; native errors of fetch and
 * JSON parsing ("Failed to fetch", "Unexpected token") fall back to a dictionary text.
 */
export class ServerMessageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ServerMessageError';
  }
}

/** The server's text when `body.error` is one, otherwise the dictionary `fallback` */
export function serverMessageOf(body: unknown, fallback: string): string {
  const error = body && typeof body === 'object' ? (body as { error?: unknown }).error : undefined;
  return typeof error === 'string' && error ? error : fallback;
}

/** Text to show for a caught error: the server's message or the dictionary `fallback` */
export const shownMessage = (err: unknown, fallback: string): string =>
  err instanceof ServerMessageError && err.message ? err.message : fallback;
