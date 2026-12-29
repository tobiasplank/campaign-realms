/**
 * Keeps one of the reader's own characters linked to the running encounter
 * while the encounters page is open (phase P6b): shows nothing, books
 * changes by DM roles into the play state, also those handed over from earlier
 * fights, and reports hit points. The
 * character page does the same through its play session.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { later } from '../base/Later';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import { openOwnSection, storeSection, type SectionHandle } from '../../lib/characters/client';
import { isStateShared, type CharacterRecord } from '../../lib/characters/wire';
import type { Identity } from '../../lib/crypto/identity';
import type { DerivedSheet } from '../../lib/encounters/initiative';
import { emptyPlayState, normalizePlayState, parsePlayState, playLimits, type CharacterPlayState, type PlayLimits } from '../../lib/play/state';
import { ownRebase, showSheetConflict } from '../play/ownPlayState';
import { useFittedPlay } from '../play/useFittedPlay';
import { usePlayState, type PlayStateStore, type PlayStateWriter } from '../play/usePlayState';
import { useEncounterLink } from './useEncounterLink';

const HandedValues = later(() => import('./HandedValues'));

interface CharacterLinkProps {
  campaignId: string;
  record: CharacterRecord;
  derived: DerivedSheet;
  /** Of the sheet `derived` comes from; goes up when a DM role changes the character during the fight */
  sheetRevision: number;
  identity: Identity;
  dictionary: TranslationDictionary;
  /** Reports the play state, so spells in the encounter spend slots like on the sheet (phase E5) */
  onPlay?: (characterId: string, play: OwnPlay | null, blocked?: PlayBlock) => void;
}

/** Why a linked character's play state can't be written here (S0, B4): its section is damaged or waits for re-encryption */
export type PlayBlock = 'damaged' | 'rekey';

/** A linked character's play state and how to change it */
export interface OwnPlay {
  state: CharacterPlayState;
  limits: PlayLimits;
  /** After waiting for the fight only as a function: another device may have changed the sheet meanwhile */
  update: PlayStateStore['update'];
}

type Opened = { value: CharacterPlayState | null; handle: SectionHandle | null; damaged: boolean };

export default function CharacterLink(props: CharacterLinkProps) {
  const { record, identity } = props;
  const [opened, setOpened] = useState<Opened | null>(null);
  useEffect(() => {
    let active = true;
    openOwnSection(record.id, 'state', record.sections.state, identity)
      .then((result) => active && setOpened(result.ok ? { value: result.value, handle: result.handle, damaged: false } : { value: null, handle: null, damaged: result.reason === 'damaged' }))
      .catch((err) => console.error('[encounters] Opening the play state failed:', err));
    return () => {
      active = false;
    };
  }, [record, identity]);
  return opened ? <Linked {...props} opened={opened} /> : null;
}

function Linked({ campaignId, record, derived, sheetRevision, identity, dictionary, opened, onPlay }: CharacterLinkProps & { opened: Opened }) {
  const limits = useMemo(() => playLimits(derived.sheet, derived.content), [derived]);
  const stateKey = useRef<string | null>(record.sections.state?.wrappedKey ?? null);
  // DM roles read the play state, too: a character who never had one gets it here first, and its own page may never open
  const shared = useRef(isStateShared(record));
  const store = useCallback<PlayStateWriter>(
    async (value, handle) => {
      const result = await storeSection(record.id, 'state', value, handle, identity, stateKey.current);
      stateKey.current = result.stored.wrappedKey;
      if (!shared.current) {
        shared.current = true;
        import('../../lib/characters/shareState')
          .then(({ shareState }) => shareState(campaignId, { ...record, sections: { ...record.sections, state: result.stored } }, identity))
          .catch((err: unknown) => {
            console.error('[encounters] Sharing the play state with the DM roles failed:', err);
            // Tried again with the next change
            shared.current = false;
          });
      }
      return result.handle;
    },
    [campaignId, record, identity],
  );
  const rebase = useMemo(() => ownRebase(record.id, identity, (stored) => (stateKey.current = stored.wrappedKey)), [record.id, identity]);
  const writable = !opened.damaged && !record.rekeyRequired;
  const play = usePlayState({
    keyVersion: record.keyVersion,
    initial: normalizePlayState(opened.value ?? emptyPlayState(), limits),
    handle: opened.handle,
    limits,
    enabled: writable,
    store,
    rebase,
    onConflict: (own) => showSheetConflict(dictionary, own),
    channel: `character:${record.id}`,
    parse: parsePlayState,
  });
  useFittedPlay(play, limits, sheetRevision, writable);
  // Only the page that stores this character books the fight (S2: one writer per browser)
  useEncounterLink({
    link: { campaignId, characterId: record.id, identity },
    state: play.state,
    update: play.update,
    limits,
    enabled: writable && play.leader,
    settled: play.settled,
    bookedText: dictionary.encounters.run.booked,
  });
  const requestLink = useMemo(() => ({ campaignId, characterId: record.id }), [campaignId, record.id]);
  const { state, update } = play;
  useEffect(() => {
    if (!onPlay) return;
    onPlay(record.id, writable ? { state, limits, update } : null, writable ? undefined : opened.damaged ? 'damaged' : 'rekey');
  }, [onPlay, record.id, writable, opened.damaged, state, limits, update]);
  useEffect(() => () => onPlay?.(record.id, null), [onPlay, record.id]);
  return (
    <HandedValues
      link={requestLink}
      stateKey={play.sectionKey}
      state={state}
      limits={limits}
      update={update}
      taken={play.taken}
      enabled={writable && play.leader}
      settled={play.settled}
      changedText={dictionary.encounters.run.booked}
    />
  );
}
