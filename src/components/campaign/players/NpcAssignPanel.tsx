/** Who leads an NPC and which parties it belongs to, in the list of NPCs and on its page */
import { useState } from 'react';
import Button from '../../base/Button';
import SelectField from '../../base/SelectField';
import Toggle from '../../base/Toggle';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/campaign';
import '../../../i18n/parts/npcs';
import '../../../i18n/parts/players';
import type { CampaignPlayer } from '../../../lib/characters/server';
import type { NpcRecord } from '../../../lib/npcs/wire';
import { PartyAssign } from '../workspace/CampaignParties';
import type { usePartyData } from '../workspace/usePartyData';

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
  parties: ReturnType<typeof usePartyData>;
  onSave: (userId: string | null, canPlay: boolean) => Promise<void>;
}) {
  const t = dictionary.npcs;
  const [target, setTarget] = useState(record.settings.controllerId ?? '');
  const [canPlay, setCanPlay] = useState(record.settings.canPlay);
  const [busy, setBusy] = useState(false);
  const combat = record.settings.combat !== 'none';
  return (
    <div className="space-y-4">
      <div className="space-y-3">
        <p className="text-xs font-semibold text-fg-secondary">{t.assignTitle}</p>
        <p className="text-xs text-fg-muted">{t.assignHint}</p>
        <div className="flex flex-wrap items-end gap-3">
          <SelectField
            className="min-w-56"
            label={t.member}
            value={target}
            onChange={setTarget}
            options={[{ value: '', label: t.nobody }, ...members.map((member) => ({ value: member.id, label: member.name || dictionary.players.unnamedMember }))]}
          />
          <Button
            size="sm"
            variant="primary"
            busy={busy}
            onClick={async () => {
              setBusy(true);
              await onSave(target || null, Boolean(target) && combat && canPlay);
              setBusy(false);
            }}
          >
            {t.saveAssignment}
          </Button>
        </div>
        {combat && target && <Toggle checked={canPlay} onChange={setCanPlay} label={t.canPlay} description={t.canPlayHint} />}
      </div>
      <div>
        <p className="text-xs font-semibold text-fg-secondary mb-2">{dictionary.parties.assign}</p>
        <PartyAssign campaignId={campaignId} characterId={record.id} isDm data={parties} labels={dictionary.parties} />
      </div>
    </div>
  );
}
