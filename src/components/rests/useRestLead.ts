/**
 * A DM role sets how long the group rests: what is typed shows at once here
 * and, a moment later, at everybody else. Starting waits until the last
 * change is stored, so nobody rests longer or shorter than what stands there.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { restOfLength } from '../../lib/calendar/time';
import type { OpenRest } from '../../lib/rests/openRest';
import type { RestPlan } from '../../lib/rests/plan';
import { sealRestPlan } from '../../lib/rests/seal';
import { startForCertain } from '../../lib/rests/start';
import { RestChanged, fetchRests, sendRestAction } from '../../lib/rests/wire';

const SEND_MS = 400;

/** Who was ready agreed to a short or a long rest; those who trance have a bound of their own */
const sameTerms = (a: RestPlan, b: RestPlan) => restOfLength(a.minutes) === restOfLength(b.minutes) && restOfLength(a.minutes, true) === restOfLength(b.minutes, true);
const samePlan = (a: RestPlan, b: RestPlan) => JSON.stringify(a) === JSON.stringify(b);

interface Lead {
  plan: RestPlan;
  change: (plan: RestPlan) => void;
  /** Stores what is still on its way and starts the rest */
  start: () => Promise<void>;
}

export function useRestLead({ campaignId, keys, rest, onFailed, onSilence }: { campaignId: string; keys: CampaignKeys; rest: OpenRest; onFailed: (changed: boolean) => void; /** Whether the rest began is open until the connection is back */ onSilence: () => void }): Lead {
  const [draft, setDraft] = useState<RestPlan | null>(null);
  /** What the server holds, also right after an own change */
  const stored = useRef({ revision: rest.revision, plan: rest.plan });
  if (rest.revision > stored.current.revision) stored.current = { revision: rest.revision, plan: rest.plan };
  const wanted = useRef<RestPlan | null>(null);
  /** The last own change the server took, and the revision it made */
  const landed = useRef<{ revision: number; plan: RestPlan } | null>(null);
  const sending = useRef<Promise<void>>(Promise.resolve());
  const failed = useRef(onFailed);
  failed.current = onFailed;
  const silence = useRef(onSilence);
  silence.current = onSilence;
  const restId = rest.id;

  const send = useCallback(async () => {
    const plan = wanted.current;
    const before = stored.current;
    if (!plan || samePlan(plan, before.plan)) return;
    await sendRestAction(campaignId, { action: 'revise', id: restId, revision: before.revision, newTerms: !sameTerms(plan, before.plan), plan: await sealRestPlan(keys, restId, plan) });
    stored.current = { revision: before.revision + 1, plan };
    landed.current = stored.current;
  }, [campaignId, keys, restId]);
  /** One after the other: each change names the revision the one before made */
  const flush = useCallback(() => {
    const next = sending.current.then(send);
    sending.current = next.catch(() => undefined);
    return next;
  }, [send]);

  // Someone else's change counts once nothing of one's own is on its way
  useEffect(() => {
    const own = landed.current;
    const arrived = own !== null && own.plan === wanted.current && rest.revision >= own.revision;
    if (wanted.current && (arrived || samePlan(wanted.current, rest.plan))) {
      wanted.current = null;
      setDraft(null);
    }
  }, [rest.revision, rest.plan]);

  const giveUp = useCallback((err: unknown) => {
    console.error('[rests] Changing the rest failed:', err);
    wanted.current = null;
    setDraft(null);
    failed.current(err instanceof RestChanged);
  }, []);

  useEffect(() => {
    // Too short or too long stays here: nobody else needs what is half typed
    if (!draft || restOfLength(draft.minutes) === null) return;
    const timer = window.setTimeout(() => void flush().catch(giveUp), SEND_MS);
    return () => window.clearTimeout(timer);
  }, [draft, flush, giveUp]);

  const change = useCallback((plan: RestPlan) => {
    wanted.current = plan;
    setDraft(plan);
  }, []);
  const start = useCallback(async () => {
    try {
      await flush();
      const { revision } = stored.current;
      await startForCertain({
        id: restId,
        revision,
        send: () => sendRestAction(campaignId, { action: 'start', id: restId, revision }),
        ask: () => fetchRests(campaignId),
        onSilence: () => silence.current(),
      });
    } catch (err) {
      giveUp(err);
      throw err;
    }
  }, [campaignId, restId, flush, giveUp]);
  return { plan: draft ?? rest.plan, change, start };
}
