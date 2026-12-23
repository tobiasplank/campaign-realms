/**
 * Work beside the page (package S5 of
 * documentation/20261223_audit_2a_fixplan.md, findings A2-P-4 and A2-P-9): a
 * worker of our own origin answers questions one after the other, so long
 * calculations with keys never stop the page. Keys and results stay in the
 * member's browser. Where a worker can't start (tests, the assistant, a page
 * older than the files on the server), `call` fails with
 * `WorkerUnavailableError` and callers do the work themselves.
 */
import { isObject } from '../validate';

export class WorkerUnavailableError extends Error {
  constructor() {
    super('The worker is not available');
    this.name = 'WorkerUnavailableError';
  }
}

/** The message a worker gets and the one it answers with */
interface Message {
  id: number;
  body: unknown;
}

const messageOf = (value: unknown): Message | null => (isObject(value) && typeof value.id === 'number' && 'body' in value ? { id: value.id, body: value.body } : null);

export interface WorkerCalls {
  /** False once the worker could not start or broke */
  usable: () => boolean;
  /** The worker's answer, unchecked: callers parse it */
  call: (body: unknown) => Promise<unknown>;
  /** Ends the worker and what it holds; the next call starts a new one */
  stop: () => void;
}

/** `start` must hold the literal `new Worker(new URL(...), ...)`, which the build looks for */
export function workerCalls(start: () => Worker): WorkerCalls {
  let worker: Worker | null = null;
  let broken = typeof Worker === 'undefined';
  let last = 0;
  const waiting = new Map<number, { resolve: (body: unknown) => void; reject: (reason: Error) => void }>();
  const stop = () => {
    worker?.terminate();
    worker = null;
    for (const { reject } of waiting.values()) reject(new WorkerUnavailableError());
    waiting.clear();
  };
  const fail = () => {
    broken = true;
    stop();
  };
  const open = (): Worker => {
    const opened = start();
    opened.onmessage = (event: MessageEvent<unknown>) => {
      const answer = messageOf(event.data);
      if (!answer) return;
      waiting.get(answer.id)?.resolve(answer.body);
      waiting.delete(answer.id);
    };
    opened.onerror = fail;
    opened.onmessageerror = fail;
    return opened;
  };
  return {
    usable: () => !broken,
    stop,
    call: (body) => {
      if (broken) return Promise.reject(new WorkerUnavailableError());
      try {
        worker ??= open();
        const id = ++last;
        const target = worker;
        return new Promise((resolve, reject) => {
          waiting.set(id, { resolve, reject });
          target.postMessage({ id, body } satisfies Message);
        });
      } catch {
        fail();
        return Promise.reject(new WorkerUnavailableError());
      }
    },
  };
}

/** The worker's side: answers every message with what `work` makes of it */
export function answerCalls(work: (body: unknown) => Promise<unknown>): void {
  self.onmessage = (event: MessageEvent<unknown>) => {
    const message = messageOf(event.data);
    if (!message) return;
    work(message.body)
      .then((body) => self.postMessage({ id: message.id, body } satisfies Message))
      // Reported as the worker's error, so the page does the work itself
      .catch((err: unknown) => setTimeout(() => { throw err; }));
  };
}
