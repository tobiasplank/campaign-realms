/**
 * Takes over what DM roles changed in the values of an own character while
 * neither its sheet nor the fight is open (OwnValues.tsx): links the
 * character for that moment as the fight's pages do, which books in the
 * right order and only once, and lets go when everything is stored. Until
 * then the changes stay on the server, so ending early loses nothing.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/encounters';
import type { CampaignKeys } from '../../../lib/campaign/keys';
import type { Identity } from '../../../lib/crypto/identity';
import CharacterLink from '../../encounters/CharacterLink';
import { loadLinkedCharacter, type LinkedCharacter } from './linkedCharacter';

/** Nothing left to do for this long: a fight being loaded may still have something to book */
const QUIET_MS = 4_000;
/** Without a network it lets go, and the page looks again later */
const LONGEST_MS = 90_000;

interface ValuesTakeoverProps {
  characterId: string;
  campaignId: string;
  identity: Identity;
  keys: CampaignKeys;
  lang: Locale;
  fights: boolean;
  onDone: () => void;
}

export default function ValuesTakeover(props: ValuesTakeoverProps) {
  const { campaignId, identity, lang, fights } = props;
  const [linked, setLinked] = useState<LinkedCharacter | null>(null);
  const first = useRef(props);
  const quiet = useRef<number | null>(null);
  const over = useRef(false);
  const finish = useCallback(() => {
    if (over.current) return;
    over.current = true;
    first.current.onDone();
  }, []);
  useEffect(() => {
    let active = true;
    loadLinkedCharacter({ ...first.current, fresh: true })
      .then((result) => active && (result ? setLinked(result) : finish()))
      .catch((err: unknown) => {
        console.error('[play] Loading the character for changes of a DM role failed:', err);
        finish();
      });
    const longest = window.setTimeout(finish, LONGEST_MS);
    return () => {
      active = false;
      window.clearTimeout(longest);
      if (quiet.current !== null) window.clearTimeout(quiet.current);
    };
  }, [finish]);
  const onIdle = useCallback(
    (idle: boolean) => {
      if (quiet.current !== null) window.clearTimeout(quiet.current);
      quiet.current = idle ? window.setTimeout(finish, QUIET_MS) : null;
    },
    [finish],
  );
  if (!linked) return null;
  const dictionary = getTranslations(lang);
  // A conflict asks for nothing here: the next try starts from what the server holds
  return <CharacterLink campaignId={campaignId} record={linked.record} derived={linked.derived} identity={identity} dictionary={dictionary} fights={fights} changedText={dictionary.characters.play.requests.changed} onIdle={onIdle} onConflict={finish} />;
}
