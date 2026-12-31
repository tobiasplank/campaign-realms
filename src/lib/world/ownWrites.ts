/**
 * What this page is storing in the register at the moment. An entry and what
 * stands beside it are several rows, and the DM automat hears of the first one
 * while the others are still on their way: it waits, so both never write the
 * same row.
 */
const running = new Set<Promise<unknown>>();

export function ownWrite<T>(write: () => Promise<T>): Promise<T> {
  const work = write();
  running.add(work);
  const over = () => void running.delete(work);
  work.then(over, over);
  return work;
}

export async function ownWritesDone(): Promise<void> {
  while (running.size > 0) await Promise.allSettled(running);
}
