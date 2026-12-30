/**
 * What DM roles change in the values of own characters (hit points,
 * conditions, slots), and a rest of the whole group, is taken over on any page of the campaign, without the
 * sheet being open: one window of the browser does it
 * (src/lib/play/waitingChanges.ts). Rolls they ask for: OwnRolls.tsx.
 * Waits until the vault is open in this tab; it never asks for it.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { later } from '../../base/Later';
import { useDmAutomat } from './useDmAutomat';
import type { Locale } from '../../../i18n';
import type { CampaignKeys } from '../../../lib/campaign/keys';
import type { Identity } from '../../../lib/crypto/identity';
import { characterChannel, inOneWindow, isStoredHere } from '../../../lib/play/playLock';
import { fetchWaitingChanges } from '../../../lib/play/requests';
import { watchChanges } from '../../../lib/play/waitingChanges';

const ValuesTakeover = later(() => import('./ValuesTakeover'), { failed: ({ onDone }) => onDone() });
const TABLES = ['character_play_requests', 'campaign_rests'] as const;
/** This long the page's own answer says which changes wait; a vault opened later may have missed one */
const FRESH_MS = 15_000;
/** One signal makes every own character look at the same time: they share the answer. Shorter than the wait before a look (`START_MS`), so no signal gets an older one */
const ONE_ANSWER_MS = 500;

interface OwnValuesProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  /** Own characters of the campaign; `changes`: some waited when the page was made */
  characters: readonly { id: string; changes: boolean }[];
  /** The campaign has encounters: what they booked counts, too */
  fights: boolean;
}

interface Opened {
  keys: CampaignKeys;
  identity: Identity;
}

export default function OwnValues({ lang, userId, campaignId, characters, fights }: OwnValuesProps) {
  const [opened, setOpened] = useState<Opened | null>(null);
  const [looks, setLooks] = useState({ count: 0, all: false });
  useDmAutomat(
    userId,
    campaignId,
    TABLES,
    async (keys, identity, first) => {
      setOpened({ keys, identity });
      setLooks(({ count }) => ({ count: count + 1, all: !first || performance.now() > FRESH_MS }));
    },
    // A change between the page's answer and the stream is announced to nobody
    { catchUp: 'always' },
  );
  const asked = useRef<{ at: number; answer: Promise<string[]> } | null>(null);
  const waiting = useCallback(() => {
    const now = Date.now();
    if (!asked.current || now - asked.current.at >= ONE_ANSWER_MS) asked.current = { at: now, answer: fetchWaitingChanges(campaignId) };
    return asked.current.answer;
  }, [campaignId]);
  if (!opened) return null;
  return characters.filter(({ changes }) => changes || looks.all).map(({ id }) => <OwnValue key={id} characterId={id} campaignId={campaignId} lang={lang} fights={fights} opened={opened} look={looks.count} waiting={waiting} />);
}

function OwnValue({ characterId, campaignId, lang, fights, opened, look, waiting }: Pick<OwnValuesProps, 'campaignId' | 'lang' | 'fights'> & { characterId: string; opened: Opened; look: number; waiting: () => Promise<string[]> }) {
  /** What the takeover under way ends with */
  const [done, setDone] = useState<(() => void) | null>(null);
  const watch = useRef<ReturnType<typeof watchChanges> | null>(null);
  useEffect(() => {
    const watching = watchChanges({
      waits: async () => (await waiting()).includes(characterId),
      elsewhere: () => isStoredHere(characterChannel(characterId)),
      takeOver: () =>
        inOneWindow(
          characterChannel(characterId),
          () =>
            new Promise<void>((resolve) => {
              setDone(() => () => {
                setDone(null);
                resolve();
              });
            }),
        ),
    });
    watch.current = watching;
    return () => {
      watch.current = null;
      watching.stop();
    };
  }, [characterId, waiting]);
  useEffect(() => watch.current?.look(), [look]);
  return done && <ValuesTakeover characterId={characterId} campaignId={campaignId} lang={lang} fights={fights} keys={opened.keys} identity={opened.identity} onDone={done} />;
}
