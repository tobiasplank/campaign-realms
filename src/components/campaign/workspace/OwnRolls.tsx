/**
 * The rolls DM roles ask of own characters show on any page of the campaign,
 * in every window, without the sheet being open (RollTakeover.tsx). Waits
 * until the vault is open in this tab; it never asks for it.
 */
import { useCallback, useState } from 'react';
import { later } from '../../base/Later';
import { useDmAutomat } from './useDmAutomat';
import type { Locale } from '../../../i18n';
import type { CampaignKeys } from '../../../lib/campaign/keys';
import type { Identity } from '../../../lib/crypto/identity';
import { fetchPlayRequests } from '../../../lib/play/requests';

const RollTakeover = later(() => import('./RollTakeover'), { failed: ({ onDone }) => onDone() });
const TABLES = ['character_play_requests'] as const;
/** This long the page's own answer says where rolls wait; a vault opened later may have missed one */
const FRESH_MS = 15_000;

interface OwnRollsProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  /** Own characters of the campaign; `rolls`: some waited when the page was made */
  characters: readonly { id: string; publicId: string; rolls: boolean }[];
  /** The campaign has encounters: what they booked counts, too */
  fights: boolean;
}

interface Asked {
  keys: CampaignKeys;
  identity: Identity;
  /** Characters with rolls that wait on the server */
  waiting: ReadonlySet<string>;
}

export default function OwnRolls({ lang, userId, campaignId, characters, fights }: OwnRollsProps) {
  const [asked, setAsked] = useState<Asked | null>(null);
  /** Characters whose rolls show here, each until its last one is done and stored */
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set());
  useDmAutomat(
    userId,
    campaignId,
    TABLES,
    async (keys, identity, first) => {
      const fresh = first && performance.now() < FRESH_MS;
      const found = await Promise.all(characters.map(async ({ id, rolls }) => (fresh ? rolls : (await fetchPlayRequests(id)).some(({ kind }) => kind === 'roll'))));
      const waiting = new Set(characters.filter((_, index) => found[index]).map(({ id }) => id));
      setAsked({ keys, identity, waiting });
      setShown((current) => new Set([...current, ...waiting]));
    },
    // A roll asked between the page's answer and the stream is announced to nobody
    { throttleMs: 300, catchUp: 'always' },
  );
  const onDone = useCallback((characterId: string) => setShown((current) => new Set([...current].filter((id) => id !== characterId))), []);
  if (!asked) return null;
  return characters
    .filter(({ id }) => shown.has(id))
    .map(({ id, publicId }) => (
      <RollTakeover key={id} characterId={id} publicId={publicId} named={characters.length > 1} waiting={asked.waiting.has(id)} userId={userId} campaignId={campaignId} lang={lang} fights={fights} keys={asked.keys} identity={asked.identity} onDone={() => onDone(id)} />
    ));
}
