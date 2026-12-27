/**
 * A DM role at a player's sheet: shows what the player's device stored last
 * and sends the DM role's own changes there as play requests
 * (src/lib/play/sendChange.ts).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { SectionHandle } from '../../lib/characters/client';
import type { PlayOutcome } from '../../lib/play/requests';
import { arrivedIds, sendChange, takeState, type ChangeSender, type Sent } from '../../lib/play/sendChange';
import type { CharacterPlayState } from '../../lib/play/state';
import type { ExternalState } from '../play/useExternal';
import type { PlayStateWriter } from '../play/usePlayState';

/** `outcomes`: what became of the changes `open` named, asked for before this state was loaded */
export interface OpenedPlayState {
  value: CharacterPlayState;
  handle: SectionHandle;
  outcomes?: Record<string, PlayOutcome>;
}

/** Whether the server has the last changes: on their way again after a lost answer, or there and waiting for the owner's device */
export type ChangesWait = 'server' | 'device' | null;
/** A change that may not count: nobody knows, or the owner's device left it out */
export type ChangeLost = 'unclear' | 'dropped' | null;

interface DmChanges {
  external: ExternalState | null;
  waiting: ChangesWait;
  lost: ChangeLost;
  /** The member has read about it */
  forgetLost: () => void;
  /** Changes to ask the server for before the newest state is loaded */
  open: () => string[];
  store: PlayStateWriter;
}

/** `reload`: loads the newest state, after asking what became of the changes `open` names */
export function useDmChanges(opened: OpenedPlayState | null, sender: ChangeSender | null, reload: () => void): DmChanges {
  const sent = useRef<Sent | null>(null);
  const revision = useRef<number | null>(null);
  /** A newer state counts once; the same state with other limits keeps what was sent since */
  const newest = useRef<CharacterPlayState | null>(null);
  const closed = useRef(new Set<string>());
  /** The owner's device may have stored the change on its way while this page could not ask for it yet: no signal comes any more */
  const missed = useRef(false);
  const [external, setExternal] = useState<ExternalState | null>(null);
  const [waiting, setWaiting] = useState<ChangesWait>(null);
  const [lost, setLost] = useState<ChangeLost>(null);

  const stillOpen = useCallback(() => arrivedIds(sent.current).filter((id) => !closed.current.has(id)), []);
  const open = useCallback(() => {
    if (sent.current?.open.some((item) => !item.arrived && !closed.current.has(item.id))) missed.current = true;
    return stillOpen();
  }, [stillOpen]);
  const take = useCallback(() => {
    setExternal((): ExternalState => (now, normalize) => {
      const taken = newest.current;
      newest.current = null;
      return takeState(sent, now, { newest: taken, closed: closed.current, normalize });
    });
  }, []);

  useEffect(() => {
    if (!opened) return;
    const newer = revision.current === null || opened.handle.revision > revision.current;
    if (newer) {
      revision.current = opened.handle.revision;
      newest.current = opened.value;
    }
    const finished = stillOpen().filter((id) => (opened.outcomes?.[id] ?? 'waiting') !== 'waiting');
    for (const id of finished) closed.current.add(id);
    // A state loaded after the owner's device stored a change holds it, also when that is not the newest one
    if (newer || finished.length > 0) take();
    if (finished.length === 0) return;
    if (stillOpen().length === 0) setWaiting((now) => (now === 'device' ? null : now));
    if (finished.some((id) => opened.outcomes?.[id] === 'unknown')) setLost('unclear');
    else if (finished.some((id) => opened.outcomes?.[id] === 'dropped')) setLost('dropped');
  }, [opened, stillOpen, take]);

  const store = useCallback<PlayStateWriter>(
    async (value, handle) => {
      if (!sender) return handle;
      missed.current = false;
      let arrived: boolean;
      try {
        const change = await sendChange(sent, value, sender, () => {
          missed.current = true;
          setWaiting('server');
        });
        arrived = change?.result === 'arrived';
        if (change?.result === 'unclear') {
          closed.current.add(change.id);
          take();
          setLost('unclear');
        }
      } finally {
        setWaiting(stillOpen().length > 0 ? 'device' : null);
      }
      if (arrived && missed.current) reload();
      return handle;
    },
    [sender, stillOpen, take, reload],
  );
  const forgetLost = useCallback(() => setLost(null), []);
  return { external, waiting, lost, forgetLost, open, store };
}
