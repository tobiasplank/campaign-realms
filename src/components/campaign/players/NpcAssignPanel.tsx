/** Who leads an NPC and which parties it belongs to, in the list of NPCs and on its page */
import { useState } from 'react';
import Button from '../../base/Button';
import ChoiceRows from '../../base/ChoiceRows';
import Toggle from '../../base/Toggle';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/campaign';
import '../../../i18n/parts/npcs';
import '../../../i18n/parts/players';
import type { CampaignPlayer } from '../../../lib/characters/server';
import type { NpcRecord } from '../../../lib/npcs/wire';
import { PartyAssign } from '../workspace/CampaignParties';
import type { usePartyData } from '../workspace/usePartyData';
import '../../../styles/campaign.css';

export default function NpcAssignPanel({
  record,
  members,
  dictionary,
  campaignId,
  parties,
  onSave,
}: {
  record: NpcRecord;
  members: CampaignPlayer[];
  dictionary: TranslationDictionary;
  campaignId: string;
  /** Null where the parties have an entry of their own */
  parties: ReturnType<typeof usePartyData> | null;
  onSave: (userId: string | null, canPlay: boolean) => Promise<void>;
}) {
  const t = dictionary.npcs;
  const [target, setTarget] = useState(record.settings.controllerId ?? '');
  const [canPlay, setCanPlay] = useState(record.settings.canPlay);
  const [busy, setBusy] = useState(false);
  const combat = record.settings.combat !== 'none';
  return (
    <div className="space-y-5 pb-3">
      <ChoiceRows
        label={t.member}
        hideLabel
        value={target}
        onChange={setTarget}
        options={[{ value: '', label: t.nobody }, ...members.map((member) => ({ value: member.id, label: member.name || dictionary.players.unnamedMember, disabled: busy }))]}
        hint={t.assignHint}
      />
      {combat && target && (
        <div className="realm-surface px-4 py-3">
          <Toggle checked={canPlay} onChange={setCanPlay} label={t.canPlay} description={t.canPlayHint} />
        </div>
      )}
      <div className="flex justify-center">
        <Button
          variant="primary"
          className="w-full max-w-80"
          busy={busy}
          disabled={target === (record.settings.controllerId ?? '') && canPlay === record.settings.canPlay}
          onClick={async () => {
            setBusy(true);
            await onSave(target || null, Boolean(target) && combat && canPlay);
            setBusy(false);
          }}
        >
          {t.saveAssignment}
        </Button>
      </div>
      {parties && (
        <div>
          <h3 className="realm-section-title">{dictionary.parties.assign}</h3>
          <PartyAssign campaignId={campaignId} characterId={record.id} isDm data={parties} dictionary={dictionary} />
        </div>
      )}
    </div>
  );
}
