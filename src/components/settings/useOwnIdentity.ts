/** The member's own keys on the vault page: `null` while the browser looks, then open or not. It never asks for the vault password */
import { useEffect, useState } from 'react';
import { loadIdentityState, type Identity } from '../../lib/crypto/identity';
import { onIdentityUnlocked } from '../../lib/realtime/events';

export type OwnIdentity = { state: 'open'; identity: Identity } | { state: 'locked' };

export function useOwnIdentity(userId: string): OwnIdentity | null {
  const [own, setOwn] = useState<OwnIdentity | null>(null);
  useEffect(() => {
    let gone = false;
    const look = () =>
      void loadIdentityState(userId)
        .catch(() => null)
        .then((found) => {
          if (!gone) setOwn(found?.state === 'unlocked' ? { state: 'open', identity: found.identity } : { state: 'locked' });
        });
    look();
    const stop = onIdentityUnlocked(look);
    return () => {
      gone = true;
      stop();
    };
  }, [userId]);
  return own;
}
