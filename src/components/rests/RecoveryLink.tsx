/**
 * Holds an own character's play state while the window of the rest shows what
 * it brought, and until the last die rolled there is stored. The page takes
 * the rest over itself (campaign/workspace/OwnValues.tsx or the open sheet);
 * where nothing says so, this link does it. Shows nothing.
 */
import { useCallback, useEffect, useState } from 'react';
import CharacterLink, { type OwnPlay } from '../encounters/CharacterLink';
import { loadLinkedCharacter, type LinkedCharacter } from '../campaign/workspace/linkedCharacter';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/campaign';
import '../../i18n/parts/characters';
import '../../i18n/parts/encounters';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';

const TAKE_WAIT_MS = 5_000;

export interface Recovery {
  /** null: this sheet can't be changed here */
  linked: LinkedCharacter | null;
  play: OwnPlay | null;
  /** Everything is stored */
  idle: boolean;
}

interface RecoveryLinkProps {
  lang: Locale;
  campaignId: string;
  keys: CampaignKeys;
  identity: Identity;
  characterId: string;
  /** The sheet holds the rest */
  taken: boolean;
  fights: boolean;
  onChange: (characterId: string, recovery: Recovery) => void;
}

export default function RecoveryLink({ lang, campaignId, keys, identity, characterId, taken, fights, onChange }: RecoveryLinkProps) {
  const dictionary = getTranslations(lang);
  const [ready, setReady] = useState(taken);
  const [run, setRun] = useState(0);
  const [linked, setLinked] = useState<LinkedCharacter | null | undefined>(undefined);
  const [play, setPlay] = useState<OwnPlay | null>(null);
  const [idle, setIdle] = useState(true);
  useEffect(() => {
    if (taken) return setReady(true);
    const timer = window.setTimeout(() => setReady(true), TAKE_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [taken]);
  useEffect(() => {
    if (!ready) return;
    let active = true;
    loadLinkedCharacter({ characterId, campaignId, identity, keys, fresh: true })
      .catch((err: unknown) => {
        console.error('[rests] Loading the character failed:', err);
        return null;
      })
      .then((result) => active && setLinked(result));
    return () => {
      active = false;
    };
  }, [ready, run, characterId, campaignId, identity, keys]);
  useEffect(() => {
    if (linked !== undefined) onChange(characterId, { linked, play, idle: linked === null || idle });
  }, [characterId, linked, play, idle, onChange]);
  const onPlay = useCallback((_id: string, next: OwnPlay | null) => setPlay(next), []);
  if (!linked) return null;
  return <CharacterLink key={run} campaignId={campaignId} record={linked.record} derived={linked.derived} identity={identity} dictionary={dictionary} fights={fights} onPlay={onPlay} onIdle={setIdle} onConflict={() => setRun((count) => count + 1)} />;
}
