/**
 * The reader's own characters on the encounters pages (phase P6b; split from
 * EncountersApp.tsx, fix plan documentation/20261223_audit_2a_fixplan.md, S9):
 * links their play states to running, paused and not yet booked fights and
 * keeps what the links report.
 */
import { useCallback, useMemo, useRef, useState } from 'react';
import type { LoadedEncounter } from '../../lib/encounters/client';
import type { CharacterRecord } from '../../lib/characters/wire';
import type { DerivedSheet } from '../../lib/encounters/initiative';
import { stateOf } from '../../lib/encounters/openedFights';
import { later } from '../base/Later';
import type { OwnPlay, PlayBlock } from './CharacterLink';
import type { OpenEncountersProps } from './encounterPages';
import type { OpenPausedFight } from './usePausedFights';

/** Works in the background, and only while one of the reader's characters is in a fight ([ARCH-6]) */
const CharacterLink = later(() => import('./CharacterLink'));

/** Play states of the reader's own characters in the encounter, reported by their links */
export function useOwnPlay() {
  const [plays, setPlays] = useState<ReadonlyMap<string, OwnPlay>>(new Map());
  // Own characters whose play state can't be written here, with the reason (S0, B4)
  const [blocked, setBlocked] = useState<ReadonlyMap<string, PlayBlock>>(new Map());
  const report = useCallback((characterId: string, play: OwnPlay | null, reason?: PlayBlock) => {
    setPlays((previous) => {
      if (!play && !previous.has(characterId)) return previous;
      const next = new Map(previous);
      if (play) next.set(characterId, play);
      else next.delete(characterId);
      return next;
    });
    setBlocked((previous) => {
      if (previous.get(characterId) === reason) return previous;
      const next = new Map(previous);
      if (reason) next.set(characterId, reason);
      else next.delete(characterId);
      return next;
    });
  }, []);
  return [plays, report, blocked] as const;
}

/** Characters in ended fights they haven't taken over (plan 20261221_plan_next_stage/02, phase 3) */
const unbookedCharacters = (loaded: LoadedEncounter | null): string[] => (loaded?.unbooked ?? []).map((item) => item.characterId);

interface OwnCharacterLinksProps {
  props: OpenEncountersProps;
  sheets: ReadonlyMap<string, DerivedSheet>;
  loaded: LoadedEncounter | null;
  paused: readonly OpenPausedFight[] | null;
  onPlay: (characterId: string, play: OwnPlay | null, blocked?: PlayBlock) => void;
}

/** Links the reader's own characters in running, paused and not yet booked encounters to their play state */
export default function OwnCharacterLinks({ props, sheets, loaded, paused, onPlay }: OwnCharacterLinksProps) {
  const present = useMemo(
    () =>
      new Set(
        [...(loaded?.encounter ? [loaded] : []), ...(paused ?? []).flatMap((fight) => (fight.loaded ? [fight.loaded] : []))].flatMap((fight) =>
          stateOf(fight).combatants.flatMap((item) => (item.characterId ? [item.characterId] : [])),
        ).concat(unbookedCharacters(loaded)),
      ),
    [loaded, paused],
  );
  // A link stays for the page's life: opened again, it would start from the play state the page was loaded with
  const linked = useRef(new Set<string>());
  for (const id of present) linked.current.add(id);
  // The same goes for a character changed since: its link keeps the first record and gets the new sheet
  const first = useRef(new Map<string, CharacterRecord>());
  for (const record of props.ownRecords) if (!first.current.has(record.id)) first.current.set(record.id, record);
  return (
    <>
      {props.ownRecords.map((record) => {
        const derived = sheets.get(record.id);
        return derived && linked.current.has(record.id) ? <CharacterLink key={record.id} campaignId={props.campaignId} record={first.current.get(record.id) ?? record} derived={derived} sheetRevision={record.sections.sheet?.envelope.revision ?? 0} identity={props.identity} dictionary={props.dictionary} onPlay={onPlay} /> : null;
      })}
    </>
  );
}
