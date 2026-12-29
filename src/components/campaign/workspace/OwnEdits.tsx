/**
 * What DM roles changed on own characters is taken over on any page of the
 * campaign, one character after the other (EditTakeover.tsx). Waits until
 * the vault is open in this tab; it never asks for it. The page was made
 * with the former characters (names, approvals), so it loads once more
 * afterwards, unless something is typed already.
 */
import { useRef, useState } from 'react';
import EditTakeover from '../../character/EditTakeover';
import { useDmAutomat } from './useDmAutomat';
import type { Locale } from '../../../i18n';
import type { Identity } from '../../../lib/crypto/identity';
import type { AlertTone } from '../../../lib/ui/alert';
import { queueToast, showToast } from '../../../lib/ui/toast';
import { ownTypedText, reloadPage } from '../../../lib/ui/unsavedText';

export default function OwnEdits({ lang, userId, campaignId, characterIds }: { lang: Locale; userId: string; campaignId: string; characterIds: readonly string[] }) {
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [done, setDone] = useState(0);
  const changedAny = useRef(false);
  const told = useRef<{ message: string; tone?: AlertTone }[]>([]);
  useDmAutomat(userId, campaignId, [], async (_keys, opened) => setIdentity(opened), { repeat: false });
  const characterId = characterIds[done];
  if (!identity || !characterId) return null;
  const finish = (changed: boolean) => {
    changedAny.current ||= changed;
    if (done + 1 === characterIds.length) {
      const reload = changedAny.current && ownTypedText() === '';
      for (const { message, tone } of told.current) (reload ? queueToast : showToast)(message, tone);
      if (reload) reloadPage();
    }
    setDone(done + 1);
  };
  return <EditTakeover key={characterId} characterId={characterId} campaignId={campaignId} identity={identity} lang={lang} tell={(message, tone) => void told.current.push({ message, tone })} onDone={finish} />;
}
