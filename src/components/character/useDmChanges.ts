/**
 * A DM role at a player's sheet: shows what the player's device stored last
 * and sends the DM role's own changes there as play requests
 * (src/lib/play/sendChange.ts).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { SectionHandle } from '../../lib/characters/client';
import type { PlayRequestBody } from '../../lib/play/requests';
import { sendChange, takeState, type Sent } from '../../lib/play/sendChange';
import type { CharacterPlayState } from '../../lib/play/state';
import type { ExternalState } from '../play/useExternal';
import type { PlayStateWriter } from '../play/usePlayState';

interface DmChanges {
  external: ExternalState | null;
  /** Changes sent that the owner's device hasn't stored yet (S4: "waiting for the player's device") */
  waiting: boolean;
  store: PlayStateWriter;
}

export function useDmChanges(opened: { value: CharacterPlayState; handle: SectionHandle } | null, send: ((body: PlayRequestBody) => Promise<void>) | null): DmChanges {
  const sent = useRef<Sent | null>(null);
  const revision = useRef<number | null>(null);
  const [external, setExternal] = useState<ExternalState | null>(null);
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    if (!opened || (revision.current !== null && opened.handle.revision <= revision.current)) return;
    // The owner stored a newer play state (applied a request or played on)
    if (revision.current !== null) setWaiting(false);
    revision.current = opened.handle.revision;
    // New once; the same state with other limits keeps what was sent since
    let newest: CharacterPlayState | null = opened.value;
    setExternal((): ExternalState => (now, normalize) => {
      const taken = newest;
      newest = null;
      return takeState(sent, now, taken, normalize);
    });
  }, [opened]);
  const store = useCallback<PlayStateWriter>(
    async (value, handle) => {
      if (send && (await sendChange(sent, value, send))) setWaiting(true);
      return handle;
    },
    [send],
  );
  return { external, waiting, store };
}
