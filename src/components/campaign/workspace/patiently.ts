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
onForgetShared(() => {
  for (const stop of [...waiting]) stop();
});

export interface PatientWork {
  run: (keys: CampaignKeys, identity: Identity) => Promise<void>;
  stop: () => void;
}

/** `work` answers whether trying again soon can help; `tries` counts the runs before that needed it */
export function patiently(work: (keys: CampaignKeys, identity: Identity, tries: number) => Promise<boolean>): PatientWork {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let tries = 0;
  const stop = () => {
    clearTimeout(timer);
    waiting.delete(stop);
  };
  const run = async (keys: CampaignKeys, identity: Identity): Promise<void> => {
    stop();
    if (!(await work(keys, identity, tries))) {
      tries = 0;
      return;
    }
    stop();
    timer = setTimeout(() => void run(keys, identity), RETRY_AFTER_MS[Math.min(tries, RETRY_AFTER_MS.length - 1)]);
    waiting.add(stop);
    tries += 1;
  };
  return { run, stop };
}
