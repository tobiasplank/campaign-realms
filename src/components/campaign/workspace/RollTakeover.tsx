/**
 * Rolls a DM role asked of an own character while its sheet is not open on
 * this page (OwnRolls.tsx): links the character as the fight's pages do, so
 * conditions, re-rolls and healing count as on the sheet, and lets go once
 * every roll is done and stored. Where that can't be, a hint leads to the
 * sheet: the roll stays on the server until someone rolls or declines it.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/asks';
import '../../../i18n/parts/rollStream';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/encounters';
import type { CampaignKeys } from '../../../lib/campaign/keys';
import { openOwnSection } from '../../../lib/characters/client';
import { characterPath } from '../../../lib/characters/paths';
import type { Identity } from '../../../lib/crypto/identity';
import { heal } from '../../../lib/play/state';
import { formatMessage } from '../../../lib/ui/format';
import { setNeedsYou } from '../../../lib/ui/needsYou';
import { dismissToast, showLastingToast } from '../../../lib/ui/toast';
import CharacterLink, { type OwnPlay } from '../../encounters/CharacterLink';
import AskedRolls from '../../play/AskedRolls';
import { RollStreamProvider } from '../../play/RollStream';
import { useAskedRolls } from '../../play/useAskedRolls';
import { useOwnRoller } from '../../play/useOwnRoller';
import { loadLinkedCharacter, type LinkedCharacter } from './linkedCharacter';

/** Nothing asked and everything stored for this long */
const QUIET_MS = 4_000;

interface RollTakeoverProps {
  characterId: string;
  publicId: string;
  /** The member has more characters here: the texts name this one */
  named: boolean;
  /** Rolls wait on the server */
  waiting: boolean;
  userId: string;
  campaignId: string;
  identity: Identity;
  keys: CampaignKeys;
  lang: Locale;
  fights: boolean;
  onDone: () => void;
}

interface Ready extends LinkedCharacter {
  name: string;
  stateKey: { key: Uint8Array; keyVersion: number };
}

async function load(props: RollTakeoverProps): Promise<{ name: string | null; ready: Ready | null }> {
  const linked = await loadLinkedCharacter(props);
  if (!linked) return { name: null, ready: null };
  const { record } = linked;
  const [card, state] = await Promise.all([openOwnSection(record.id, 'card', record.sections.card, props.identity), openOwnSection(record.id, 'state', record.sections.state, props.identity)]);
  const name = card.ok ? card.value.name : null;
  return { name, ready: name !== null && state.ok ? { ...linked, name, stateKey: { key: state.handle.key, keyVersion: state.handle.keyVersion } } : null };
}

export default function RollTakeover(props: RollTakeoverProps) {
  const { waiting, onDone } = props;
  /** Loaded again when another device stored over this one */
  const [run, setRun] = useState(0);
  const [loaded, setLoaded] = useState<{ name: string | null; ready: Ready | null } | null>(null);
  const latest = useRef(props);
  latest.current = props;
  useEffect(() => {
    let active = true;
    load(latest.current)
      .catch((err: unknown) => {
        console.error('[play] Loading the character for an asked roll failed:', err);
        return { name: null, ready: null };
      })
      .then((result) => active && setLoaded(result));
    return () => {
      active = false;
    };
  }, [run]);
  const failed = loaded !== null && loaded.ready === null;
  useEffect(() => {
    if (failed && !waiting) onDone();
  }, [failed, waiting, onDone]);
  if (!loaded) return null;
  if (!loaded.ready) return waiting ? <OnSheet {...props} name={loaded.name} /> : null;
  return <Rolls key={run} {...props} ready={loaded.ready} onConflict={() => setRun((count) => count + 1)} />;
}

function Rolls({ ready, named, userId, campaignId, identity, lang, fights, onDone, onConflict }: RollTakeoverProps & { ready: Ready; onConflict: () => void }) {
  const dictionary = getTranslations(lang);
  const { record, derived, name, stateKey } = ready;
  const [play, setPlay] = useState<OwnPlay | null>(null);
  const [idle, setIdle] = useState(false);
  const link = useMemo(() => ({ campaignId, characterId: record.id }), [campaignId, record.id]);
  const asked = useAskedRolls({ link, stateKey, enabled: true });
  const finished = asked.loaded && asked.asks.length === 0 && idle;
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    if (!finished) return;
    const timer = window.setTimeout(() => done.current(), QUIET_MS);
    return () => window.clearTimeout(timer);
  }, [finished]);
  const onPlay = useCallback((_id: string, next: OwnPlay | null) => setPlay(next), []);
  return (
    <RollStreamProvider campaignId={campaignId} identity={identity} characterName={name} labels={dictionary.rollStream}>
      <CharacterLink campaignId={campaignId} record={record} derived={derived} identity={identity} dictionary={dictionary} fights={fights} changedText={dictionary.characters.play.requests.changed} onPlay={onPlay} onIdle={setIdle} onConflict={onConflict} />
      {play && asked.asks.length > 0 && <Asked play={play} ready={ready} asked={asked} character={named ? name : null} userId={userId} lang={lang} />}
    </RollStreamProvider>
  );
}

function Asked({ play, ready, asked, character, userId, lang }: { play: OwnPlay; ready: Ready; asked: ReturnType<typeof useAskedRolls>; character: string | null; userId: string; lang: Locale }) {
  const dictionary = getTranslations(lang);
  const { state, limits, update } = play;
  const { roller } = useOwnRoller({ userId, name: ready.name, lang, dictionary, sheet: ready.derived.sheet, state, limits, update, writable: true });
  return <AskedRolls userId={userId} asks={asked.asks} onTake={asked.take} roller={roller} onHeal={(amount) => update((now) => heal(now, limits, amount))} character={character} dictionary={dictionary} />;
}

/** The sheet can say why the character can't be used here */
function OnSheet({ characterId, publicId, named, name, lang }: RollTakeoverProps & { name: string | null }) {
  const t = getTranslations(lang).asks;
  useEffect(() => {
    const topic = `roll:${characterId}`;
    const text = named && name ? formatMessage(t.rollOnSheetFor, { character: name }) : t.rollOnSheet;
    const href = characterPath(publicId);
    showLastingToast(text, { label: t.openSheet, run: () => window.location.assign(href) }, 'info', topic);
    setNeedsYou(topic, [{ key: topic, icon: 'dices', text, openLabel: t.open, open: href }]);
    return () => {
      dismissToast(topic);
      setNeedsYou(topic, []);
    };
  }, [characterId, publicId, named, name, t]);
  return null;
}
