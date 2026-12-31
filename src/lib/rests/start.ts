/**
 * Starting a rest of the group for certain (plan
 * 20261229_plan_shared_rest.md): the rest counts once the server has it, but
 * its answer may get lost on the way. Then the server is asked, as long as it
 * takes, because the clock in the game and the NPCs follow only a rest that
 * has begun.
 */
import { RestChanged, type RestsAnswer } from './wire';

/** Between two questions; the last one repeats */
const ASK_MS = [1_000, 2_000, 4_000, 8_000, 15_000] as const;

interface StartSteps {
  /** The rest and the revision that is to begin */
  id: string;
  revision: number;
  send: () => Promise<void>;
  ask: () => Promise<Pick<RestsAnswer, 'open' | 'last'>>;
  /** Called once when the server can't be reached at all */
  onSilence: () => void;
  wait?: (ms: number) => Promise<void>;
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Returns once this rest has begun; throws when it has not */
export async function startForCertain({ id, revision, send, ask, onSilence, wait = pause }: StartSteps): Promise<void> {
  let silent = false;
  const begun = async (): Promise<boolean> => {
    for (let tries = 0; ; tries++) {
      try {
        const { last } = await ask();
        return last?.id === id && last.revision === revision;
      } catch (err) {
        console.error('[rests] Asking whether the rest has begun failed:', err);
        if (!silent) onSilence();
        silent = true;
        await wait(ASK_MS[Math.min(tries, ASK_MS.length - 1)]);
      }
    }
  };
  try {
    await send();
    return;
  } catch (err) {
    // Refused at the first try: another DM role was faster and moves the clock
    if (err instanceof RestChanged) throw err;
    console.error('[rests] No answer whether the rest began:', err);
  }
  if (await begun()) return;
  try {
    // The first try may still be on its way: the server takes only one of them
    await send();
  } catch (err) {
    if (!(await begun())) throw err;
  }
}
