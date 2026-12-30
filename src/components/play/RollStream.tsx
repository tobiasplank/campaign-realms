/**
 * Hands rolls made for a character to the campaign's dice stream
 * (src/lib/campaign/rollStream.ts). Wizards wrap their steps in
 * `RollStreamProvider` when the character plays in a campaign; steps call
 * `useRollStream()` after rolling and get null outside a campaign.
 *
 * Sending runs in the background. The roll counts either way; a failed send
 * only shows a toast.
 */
import { createContext, useCallback, useContext, useEffect, useRef, type ReactNode } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import type { Identity } from '../../lib/crypto/identity';
import { sendRoll } from '../../lib/campaign/rollAnnounce';
import type { RollAnnouncement } from '../../lib/campaign/rollStream';
import { showToast } from '../../lib/ui/toast';

export type AnnounceRoll = (roll: RollAnnouncement) => void;

const RollStreamContext = createContext<AnnounceRoll | null>(null);
const CharacterNameContext = createContext<string | null>(null);

/** Sends a roll to the dice stream; null outside a campaign */
export const useRollStream = (): AnnounceRoll | null => useContext(RollStreamContext);

/** Name of the character the stream speaks for (Mending's character choice); null outside a provider */
export const useStreamCharacterName = (): string | null => useContext(CharacterNameContext);

export function RollStreamProvider({
  campaignId,
  identity,
  characterName,
  labels,
  children,
}: {
  campaignId: string | null;
  identity: Identity;
  /** Name shown with the roll; may change while the wizard is open */
  characterName: string;
  labels: TranslationDictionary['rollStream'];
  children: ReactNode;
}) {
  const name = useRef(characterName);
  useEffect(() => {
    name.current = characterName;
  }, [characterName]);
  const announce = useCallback<AnnounceRoll>(
    (roll) => {
      if (!campaignId) return;
      sendRoll(campaignId, identity, name.current, roll).catch((err) => {
        console.error('[rolls] Sending to the dice stream failed:', err);
        showToast(labels.sendFailed, 'warning');
      });
    },
    [campaignId, identity, labels],
  );
  return (
    <RollStreamContext.Provider value={campaignId ? announce : null}>
      <CharacterNameContext.Provider value={characterName}>{children}</CharacterNameContext.Provider>
    </RollStreamContext.Provider>
  );
}
