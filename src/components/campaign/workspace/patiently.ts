/**
 * Background work with keys that must not wait for the next signal when the
 * line breaks (plan 09): it is tried again after a while until it is done.
 * Waiting runs end when the vault is locked.
 */
import { onForgetShared } from '../../../lib/api/shared';
import type { CampaignKeys } from '../../../lib/campaign/keys';
import type { Identity } from '../../../lib/crypto/identity';

/** The last one repeats */
const RETRY_AFTER_MS = [5_000, 20_000, 60_000, 300_000] as const;

/** Waiting runs hold keys */
const waiting = new Set<() => void>();
let locks = 0;
onForgetShared(() => {
  locks += 1;
  for (const stop of [...waiting]) stop();
});

/** Asked before each step of a longer run with keys: whether the vault is still as open as when the run began */
export function sinceUnlocked(): () => boolean {
  const before = locks;
  return () => locks === before;
}

export interface PatientWork {
  run: (keys: CampaignKeys, identity: Identity) => Promise<void>;
  stop: () => void;
}

/**
 * `work` answers whether trying again soon can help; `tries` counts the runs
 * before that needed it. One run at a time: asked meanwhile, it runs once more
 * right after with the newest keys, and `run` settles after that one. Stopped
 * during a run, nothing follows it.
 */
export function patiently(work: (keys: CampaignKeys, identity: Identity, tries: number) => Promise<boolean>): PatientWork {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let tries = 0;
  let running: Promise<void> | null = null;
  let next: [CampaignKeys, Identity] | null = null;
  let stopped = false;
  const stop = () => {
    clearTimeout(timer);
    [next, stopped] = [null, true];
    waiting.delete(stop);
  };
  const runAll = async (first: [CampaignKeys, Identity]): Promise<void> => {
    try {
      for (let asked: typeof next = first; asked; ) {
        const [keys, identity]: [CampaignKeys, Identity] = asked;
        const again = await work(keys, identity, tries);
        tries = again ? tries + 1 : 0;
        [asked, next] = [next, null];
        if (asked || stopped) continue;
        if (again) timer = setTimeout(() => void run(keys, identity), RETRY_AFTER_MS[Math.min(tries, RETRY_AFTER_MS.length) - 1]);
        else waiting.delete(stop);
      }
    } finally {
      running = null;
    }
  };
  const run = (keys: CampaignKeys, identity: Identity): Promise<void> => {
    clearTimeout(timer);
    stopped = false;
    waiting.add(stop);
    if (running) next = [keys, identity];
    else running = runAll([keys, identity]);
    return running;
  };
  return { run, stop };
}
