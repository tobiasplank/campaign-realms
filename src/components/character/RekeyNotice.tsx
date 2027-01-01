/**
 * Re-encrypts a character that left its campaign without a new key version
 * (released by a DM, owner left the campaign, campaign deleted), or that a
 * DM role just handed to this user (`finishHandover`, the character stays in
 * its campaign unless it left that meanwhile). The owner's client does it as
 * soon as it opens the character; the page reloads afterwards so every view
 * works with the new keys.
 */
import { useEffect, useState } from 'react';
import Alert from '../base/Alert';
import FormerNote from '../campaign/former/FormerNote';
import type { TranslationDictionary } from '../../i18n/en';
import type { Identity } from '../../lib/crypto/identity';
import type { CharacterRecord } from '../../lib/characters/wire';
import { rekeyCharacter } from '../../lib/characters/client';
import { queueToast } from '../../lib/ui/toast';
import { RekeyRuns } from '../../lib/characters/rekeyRuns';
import { finishHandover, UnconfirmedHandoverError } from '../../lib/characters/handover';
import { ensureCampaignKeys } from '../../lib/campaign/keys';
import { formatMessage } from '../../lib/ui/format';

const running = new RekeyRuns(() => window.location.reload());
export const isRekeying = (characterId: string): boolean => running.has(characterId);

export default function RekeyNotice({
  record,
  identity,
  labels,
  handoverLabels,
}: {
  record: CharacterRecord;
  identity: Identity;
  labels: TranslationDictionary['characters']['campaign'];
  handoverLabels: TranslationDictionary['characters']['handover'];
}) {
  const [failed, setFailed] = useState(false);
  const [waits, setWaits] = useState<UnconfirmedHandoverError['toConfirm'] | null>(null);

  useEffect(() => {
    if (!record.rekeyRequired || running.has(record.id)) return;
    const campaignId = record.campaignId;
    const takeOver = async () => {
      const keys = campaignId ? await ensureCampaignKeys(campaignId, identity) : null;
      if (!(await finishHandover(record, identity, keys))) queueToast(handoverLabels.notKept, 'warning', 15_000);
    };
    running.run(record.id, () => (record.handoverFrom ? takeOver() : rekeyCharacter(record, identity))).catch((err) => {
      if (err instanceof UnconfirmedHandoverError) return setWaits(err.toConfirm);
      console.error('[characters] Re-encryption failed:', err);
      setFailed(true);
    });
  }, [record, identity, handoverLabels]);

  if (!record.rekeyRequired) return null;
  // A DM who got the character confirms it here, nobody else has to
  if (waits && waits.length > 0) {
    return (
      <div className="space-y-2">
        <Alert tone="warning">{handoverLabels.unconfirmedDm}</Alert>
        <FormerNote rows={waits} isDm onVouched={() => window.location.reload()} />
      </div>
    );
  }
  if (waits) return <Alert tone="warning">{handoverLabels.unconfirmed}</Alert>;
  if (record.handoverFrom) {
    return failed ? (
      <Alert tone="danger">{handoverLabels.finishFailed}</Alert>
    ) : (
      <Alert icon="key">{formatMessage(handoverLabels.finishing, { name: record.handoverFrom.name || handoverLabels.someone })}</Alert>
    );
  }
  return failed ? <Alert tone="danger">{labels.rekeyFailed}</Alert> : <Alert icon="key">{labels.rekeying}</Alert>;
}
