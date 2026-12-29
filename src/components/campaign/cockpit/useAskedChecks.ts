/**
 * The rolls a DM role asked several characters for (src/lib/play/askedChecks.ts):
 * sends them, follows what waits on the server and reads the answers from the
 * dice stream. What it looks like stands in AskRolls.tsx and AskRollDialog.tsx.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Identity } from '../../../lib/crypto/identity';
import type { StreamRoll } from '../../../lib/campaign/rollStream';
import type { CheckEntry } from '../../../lib/encounters/checks';
import { answerOf, ASKED_MAX, askedAgain, askOf, storeAskedChecks, storedAskedChecks, type AskAnswer, type AskedCheck, type AskedPerson } from '../../../lib/play/askedChecks';
import { loadAskPeople, type AskPerson, type AskValues } from '../../../lib/play/askPeople';
import { envelopeFor, fetchPlayRequests, postPlayRequest, takeRollRequest } from '../../../lib/play/requests';
import { useRealtime } from '../../../lib/realtime/useRealtime';

const TABLES = ['character_play_requests'] as const;
const PEOPLE_TABLES = ['characters'] as const;
/** A roll leaves the server a moment before it stands in the stream */
const ROLL_COMES_MS = 6_000;

export interface AskedChecks {
  /** Null while loading */
  people: AskPerson[] | null;
  failed: boolean;
  reload: () => void;
  /** Newest first */
  asked: readonly AskedCheck[];
  answers: ReadonlyMap<string, AskAnswer>;
  /** Sends one roll to each; returns the ids of those it did not reach */
  send: (check: CheckEntry, label: string, dc: number | null, people: readonly AskPerson[], values: ReadonlyMap<string, AskValues>) => Promise<string[]>;
  withdraw: (person: AskedPerson) => Promise<void>;
  dismiss: (asked: AskedCheck) => void;
}

interface Options {
  campaignId: string;
  userId: string;
  identity: Identity;
  lang: string;
  rolls: readonly StreamRoll[];
  /** The dialog is open: it needs the people even when nothing was asked */
  choosing: boolean;
  labelOf: (check: string) => string;
}

export function useAskedChecks({ campaignId, userId, identity, lang, rolls, choosing, labelOf }: Options): AskedChecks {
  const [people, setPeople] = useState<AskPerson[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [asked, setAsked] = useState<readonly AskedCheck[]>(() => storedAskedChecks(userId, campaignId));
  /** When a request was first missing, by id */
  const [gone, setGone] = useState<ReadonlyMap<string, number>>(new Map());
  const [now, setNow] = useState(() => Date.now());
  const [run, setRun] = useState(0);
  const [look, setLook] = useState(0);
  /** Rolls leave the stream after a while, their answers stay */
  const known = useRef(new Map<string, AskAnswer>());
  const needed = choosing || asked.length > 0;
  useRealtime(campaignId, PEOPLE_TABLES, () => setRun((count) => count + 1), { enabled: needed, throttleMs: 5_000 });

  useEffect(() => {
    if (!needed) return;
    let active = true;
    loadAskPeople(campaignId, identity, userId, lang).then(
      (list) => {
        if (!active) return;
        setPeople(list);
        setFailed(false);
      },
      (err: unknown) => {
        console.error('[ask-rolls] Loading the characters failed:', err);
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [needed, campaignId, identity, userId, lang, run]);

  const change = useCallback(
    (next: (list: readonly AskedCheck[]) => readonly AskedCheck[]) =>
      setAsked((list) => {
        const changed = next(list);
        storeAskedChecks(userId, campaignId, changed);
        return changed;
      }),
    [userId, campaignId],
  );

  const waitingFor = useMemo(() => asked.flatMap((item) => item.people).filter(({ requestId }) => !gone.has(requestId)), [asked, gone]);
  const characters = useMemo(() => [...new Set(waitingFor.map(({ characterId }) => characterId))].sort().join(','), [waitingFor]);
  useRealtime(campaignId, TABLES, () => setLook((count) => count + 1), { enabled: characters !== '', throttleMs: 300, catchUp: true });
  const latest = useRef(waitingFor);
  latest.current = waitingFor;
  useEffect(() => {
    if (characters === '') return;
    let active = true;
    // One sent while this looks is not in the answer
    const looked = latest.current;
    Promise.all(characters.split(',').map((id) => fetchPlayRequests(id))).then(
      (lists) => {
        if (!active) return;
        const open = new Set(lists.flat().map(({ id }) => id));
        const missing = looked.filter(({ requestId }) => !open.has(requestId));
        const at = Date.now();
        if (missing.length > 0) setGone((current) => new Map([...current, ...missing.map(({ requestId }): [string, number] => [requestId, at])]));
      },
      // The next signal looks again; until then they count as waiting
      (err: unknown) => console.error('[ask-rolls] Looking for waiting rolls failed:', err),
    );
    return () => {
      active = false;
    };
  }, [characters, look]);
  useEffect(() => {
    if (gone.size === 0) return;
    const timer = window.setTimeout(() => setNow(Date.now()), ROLL_COMES_MS + 100);
    return () => window.clearTimeout(timer);
  }, [gone]);

  const answers = useMemo(() => {
    const byId = new Map(people?.map((person) => [person.id, person]));
    const result = new Map<string, AskAnswer>();
    for (const { check, dc, people: ones } of asked) {
      for (const one of ones) {
        const person = byId.get(one.characterId);
        const missing = gone.get(one.requestId);
        const answer: AskAnswer = person
          ? answerOf({ label: labelOf(check), dc, person: one, name: person.name, ownerId: person.owner.id, until: askedAgain(asked, check, one), waiting: missing === undefined ? null : false }, rolls)
          : { kind: 'waiting' };
        if (answer.kind === 'rolled') known.current.set(one.requestId, answer);
        const kept = known.current.get(one.requestId) ?? answer;
        result.set(one.requestId, kept.kind === 'none' && missing !== undefined && now - missing < ROLL_COMES_MS ? { kind: 'waiting' } : kept);
      }
    }
    return result;
  }, [asked, people, gone, rolls, labelOf, now]);

  const send = useCallback<AskedChecks['send']>(
    async (check, label, dc, chosen, values) => {
      const sent = await Promise.all(
        chosen.map(async ({ id }): Promise<AskedPerson | null> => {
          const own = values.get(id);
          const entry = own?.checks.get(check.key);
          const roll = entry && askOf(entry, label);
          if (!own || !roll) return null;
          const before = Date.now();
          try {
            const envelope = await envelopeFor(own.key, id, own.keyVersion, { kind: 'roll', roll, at: before });
            await postPlayRequest(id, 'roll', envelope);
            // The server's clock dates the rolls, too; one already taken leaves this device's
            const stored = await fetchPlayRequests(id).catch(() => []);
            const created = stored.find((item) => item.id === envelope.id)?.createdAt;
            return { characterId: id, requestId: envelope.id, at: created ? Date.parse(created) : before };
          } catch (err) {
            console.error('[ask-rolls] Asking for a roll failed:', err);
            return null;
          }
        }),
      );
      const reached = sent.filter((person) => person !== null);
      if (reached.length > 0) {
        change((list) => [{ check: check.key, dc, people: reached }, ...list].slice(0, ASKED_MAX));
        // Someone may have rolled before the list knew of it
        setLook((count) => count + 1);
      }
      return chosen.filter(({ id }) => !reached.some(({ characterId }) => characterId === id)).map(({ id }) => id);
    },
    [change],
  );
  const withdraw = useCallback(
    async (person: AskedPerson) => {
      // Rolled in the same moment: then its answer comes
      if (!(await takeRollRequest(person.characterId, person.requestId))) {
        setLook((count) => count + 1);
        return;
      }
      change((list) => list.flatMap((item) => (item.people.includes(person) ? (item.people.length > 1 ? [{ ...item, people: item.people.filter((one) => one !== person) }] : []) : [item])));
    },
    [change],
  );
  const dismiss = useCallback((item: AskedCheck) => change((list) => list.filter((one) => one !== item)), [change]);
  const reload = useCallback(() => {
    setFailed(false);
    setRun((count) => count + 1);
  }, []);
  return { people, failed, reload, asked, answers, send, withdraw, dismiss };
}
