/**
 * What DM roles changed on own characters is taken over on any page of the
 * campaign, one character after the other (EditTakeover.tsx). Waits until
 * the vault is open in this tab; it never asks for it.
 */
import { useState } from 'react';
import EditTakeover from '../../character/EditTakeover';
import { useDmAutomat } from './useDmAutomat';
import type { Locale } from '../../../i18n';
import type { Identity } from '../../../lib/crypto/identity';
import { showToast } from '../../../lib/ui/toast';

export default function OwnEdits({ lang, userId, campaignId, characterIds }: { lang: Locale; userId: string; campaignId: string; characterIds: readonly string[] }) {
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [done, setDone] = useState(0);
  useDmAutomat(userId, campaignId, [], async (_keys, opened) => setIdentity(opened), { repeat: false });
  const characterId = characterIds[done];
  if (!identity || !characterId) return null;
  return <EditTakeover key={characterId} characterId={characterId} campaignId={campaignId} identity={identity} lang={lang} tell={showToast} onDone={() => setDone((count) => count + 1)} />;
}
