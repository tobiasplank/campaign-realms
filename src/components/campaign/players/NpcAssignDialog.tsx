/** "Assign" on an NPC's page; members and parties load when it opens */
import { useEffect, useState } from 'react';
import Alert from '../../base/Alert';
import Dialog from '../../base/Dialog';
import { PlaceholderRows } from '../../base/Placeholder';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/npcs';
import { fetchCampaignPlayers } from '../../../lib/characters/client';
import type { CampaignPlayer } from '../../../lib/characters/server';
import type { Identity } from '../../../lib/crypto/identity';
import type { NpcRecord } from '../../../lib/npcs/wire';
import { canBringCharacters } from '../../../lib/rbac';
import { usePartyData } from '../workspace/usePartyData';
import NpcAssignPanel from './NpcAssignPanel';

export default function NpcAssignDialog({
  record,
  identity,
  lang,
  onSave,
  onClose,
  dictionary,
}: {
  record: NpcRecord;
  identity: Identity;
  lang: string;
  /** Says itself how it went; true when it was stored */
  onSave: (userId: string | null, canPlay: boolean) => Promise<boolean>;
  onClose: () => void;
  dictionary: TranslationDictionary;
}) {
  const t = dictionary.npcs;
  const { campaignId } = record;
  const parties = usePartyData(campaignId, identity, lang);
  const [members, setMembers] = useState<CampaignPlayer[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    fetchCampaignPlayers(campaignId)
      .then((list) => active && setMembers(list.members.filter((member) => canBringCharacters(member.role))))
      .catch((err: unknown) => {
        console.error('[npc] Loading the members failed:', err instanceof Error ? err.name : 'unknown');
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [campaignId]);
  return (
    <Dialog open title={t.assign} onClose={onClose} closeLabel={dictionary.ui.close}>
      {failed ? (
        <Alert tone="danger">{t.failedAction}</Alert>
      ) : members ? (
        <NpcAssignPanel record={record} members={members} dictionary={dictionary} campaignId={campaignId} parties={parties} onSave={async (userId, canPlay) => void ((await onSave(userId, canPlay)) && onClose())} />
      ) : (
        <PlaceholderRows count={4} />
      )}
    </Dialog>
  );
}
