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
import { fetchOwnCharacter } from '../../../lib/characters/client';
import type { CharacterRecord } from '../../../lib/characters/wire';
import type { Identity } from '../../../lib/crypto/identity';
import { loadCharacterSheets, type DerivedSheet } from '../../../lib/encounters/initiative';
import { loadWizardSources } from '../../../lib/srd/wizardSources';
import CharacterLink from '../../encounters/CharacterLink';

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

interface Linked {
  record: CharacterRecord;
  derived: DerivedSheet;
}

/** The character with its limits; null where nothing can be written now. A sheet with a part missing would cut what is spent to wrong limits */
async function load({ characterId, campaignId, identity, keys }: ValuesTakeoverProps): Promise<Linked | null> {
  const [record, sources] = await Promise.all([fetchOwnCharacter(characterId), loadWizardSources()]);
  if (!record || record.campaignId !== campaignId || record.rekeyRequired || !record.sections.state) return null;
  let complete = true;
  const sheets = await loadCharacterSheets({ campaignId, keys, identity, sources, own: [record], shared: [], onGap: () => (complete = false) });
  const derived = sheets.get(characterId);
  return derived && complete ? { record, derived } : null;
}

export default function ValuesTakeover(props: ValuesTakeoverProps) {
  const { campaignId, identity, lang, fights } = props;
  const [linked, setLinked] = useState<Linked | null>(null);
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
    load(first.current)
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
