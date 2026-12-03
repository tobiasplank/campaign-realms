/**
 * Re-encrypts a character that left its campaign without a new key version
 * (released by a DM, owner left the campaign, campaign deleted). The owner's
 * client does it as soon as it opens the character; the page reloads
 * afterwards so every view works with the new keys.
 */
import { useEffect, useState } from 'react';
import Alert from '../base/Alert';
import type { TranslationDictionary } from '../../i18n/en';
import type { Identity } from '../../lib/crypto/identity';
import type { CharacterRecord } from '../../lib/characters/wire';
import { rekeyCharacter } from '../../lib/characters/client';

/** One run per character and page, also under React's double effects */
const running = new Set<string>();

export default function RekeyNotice({
  record,
  identity,
  labels,
}: {
  record: CharacterRecord;
  identity: Identity;
  labels: TranslationDictionary['characters']['campaign'];
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!record.rekeyRequired || running.has(record.id)) return;
    running.add(record.id);
    rekeyCharacter(record, identity)
      .then(() => window.location.reload())
      .catch((err) => {
        console.error('[characters] Re-encryption failed:', err);
        running.delete(record.id);
        setFailed(true);
      });
  }, [record, identity]);

  if (!record.rekeyRequired) return null;
  return failed ? <Alert tone="danger">{labels.rekeyFailed}</Alert> : <Alert tone="info">{labels.rekeying}</Alert>;
}
