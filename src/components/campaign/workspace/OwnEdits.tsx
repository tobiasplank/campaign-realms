/**
 * What DM roles change on own characters is taken over on any page of the
 * campaign as soon as it arrives (LiveEdit.tsx), the running fight included.
 * Waits until the vault is open in this tab; it never asks for it.
 */
import { useState } from 'react';
import { later } from '../../base/Later';
import { useDmAutomat } from './useDmAutomat';
import type { Locale } from '../../../i18n';
import type { Identity } from '../../../lib/crypto/identity';

const LiveEdit = later(() => import('../../character/LiveEdit'));
const TABLES = ['character_edits'] as const;
/** This long the page's own answer says which edits wait; a vault opened later may have missed one */
const FRESH_MS = 15_000;

interface OwnEditsProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  /** Own characters of the campaign; `waits`: an edit waited when the page was made */
  characters: readonly { id: string; waits: boolean }[];
}

export default function OwnEdits({ lang, userId, campaignId, characters }: OwnEditsProps) {
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [looks, setLooks] = useState({ count: 0, all: false });
  useDmAutomat(userId, campaignId, TABLES, async (_keys, opened) => {
    // A change may arrive while there is no network: its code is here by then
    LiveEdit.preload();
    setIdentity(opened);
    setLooks(({ count }) => ({ count: count + 1, all: count > 0 || performance.now() > FRESH_MS }));
  });
  if (!identity) return null;
  return characters.filter(({ waits }) => waits || looks.all).map(({ id }) => <LiveEdit key={id} characterId={id} campaignId={campaignId} identity={identity} lang={lang} look={looks.count} />);
}
