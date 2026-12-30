/**
 * What the menu of an own character asks on the page after signing in
 * (redesign, plan 20261230_plan_redesign_foundation.md, stage 3): which
 * campaign it joins, whether it leaves its campaign, whether it goes for good.
 */
import { useState } from 'react';
import Alert from '../base/Alert';
import Artwork from '../base/Artwork';
import Button from '../base/Button';
import ConfirmDialog from '../base/ConfirmDialog';
import Dialog from '../base/Dialog';
import OptionCard from '../base/OptionCard';
import { characterError, type CampaignLink } from './CharacterCards';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import '../../i18n/parts/dashboards';
import type { TranslationDictionary } from '../../i18n/en';
import { ensureCampaignKeys } from '../../lib/campaign/keys';
import { assignCharacter, CharacterApiError, deleteCharacter, rekeyCharacter } from '../../lib/characters/client';
import type { CharacterRecord } from '../../lib/characters/wire';
import type { Identity } from '../../lib/crypto/identity';
import type { PortraitRef } from '../../lib/rules/srd521/parse';
import { formatMessage } from '../../lib/ui/format';
import { cropStyle } from '../../lib/images/crop';
import { queueToast, showToast } from '../../lib/ui/toast';
import '../../styles/start.css';

export type CharacterQuestion = 'take' | 'leave' | 'delete';

interface CharacterDialogsProps {
  question: CharacterQuestion;
  dictionary: TranslationDictionary;
  record: CharacterRecord;
  identity: Identity;
  name: string;
  portrait: PortraitRef | null;
  campaign: CampaignLink | null;
  /** Those the character can join */
  campaigns: CampaignLink[];
  onClose: () => void;
}

const CampaignPicture = ({ picture }: { picture: CampaignLink['picture'] }) =>
  typeof picture === 'string' ? (
    <Artwork id={picture} sizes="12rem" className="block" />
  ) : (
    <span className="realm-art block overflow-hidden">
      <img src={picture.url} alt="" className="h-full w-full object-cover" style={cropStyle(picture.crop)} />
    </span>
  );

export default function CharacterDialogs({ question, dictionary, record, identity, name, portrait, campaign, campaigns, onClose }: CharacterDialogsProps) {
  const d = dictionary.dashboard;
  const tc = dictionary.characters.campaign;
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState<string | null>(campaigns.length === 1 ? campaigns[0].id : null);
  const [note, setNote] = useState<{ tone: 'info' | 'danger'; text: string } | null>(null);
  const values = { name, campaign: campaign?.title ?? '' };

  /** Runs one step and loads the page again; what goes wrong is told by `tell` */
  const run = async (step: () => Promise<string | null>, failed: string, tell: (text: string) => void) => {
    setBusy(true);
    setNote(null);
    try {
      const done = await step();
      if (done !== null) {
        queueToast(done);
        window.location.reload();
        return;
      }
    } catch (err) {
      console.error('[characters] Changing a character failed:', err instanceof CharacterApiError ? err.status : 'unknown');
      tell(characterError(err, failed));
    }
    setBusy(false);
  };

  if (question === 'leave') {
    return (
      <ConfirmDialog
        open
        title={d.leave.title}
        points={[
          { icon: 'check', title: d.leave.stays, text: d.leave.staysText },
          { icon: 'close', title: d.leave.left, text: formatMessage(d.leave.leftText, values) },
          { icon: 'users', title: d.leave.party, text: formatMessage(d.leave.partyText, values) },
        ]}
        keepLabel={d.leave.keep}
        label={d.leave.confirm}
        closeLabel={dictionary.ui.close}
        busy={busy}
        onClose={onClose}
        onConfirm={() =>
          void run(
            async () => {
              await rekeyCharacter(record, identity);
              return tc.removed;
            },
            tc.removeFailed,
            (text) => showToast(text, 'danger'),
          )
        }
      >
        {formatMessage(d.leave.text, values)}
      </ConfirmDialog>
    );
  }

  if (question === 'delete') {
    return (
      <ConfirmDialog
        open
        title={formatMessage(d.remove.title, values)}
        keepLabel={d.remove.keep}
        label={d.remove.confirm}
        closeLabel={dictionary.ui.close}
        busy={busy}
        onClose={onClose}
        onConfirm={() =>
          void run(
            async () => {
              // A picture shared with the campaign stays there
              await deleteCharacter(record.id, portrait && !portrait.shared ? [portrait.path] : []);
              return dictionary.characters.card.deleted;
            },
            dictionary.characters.card.deleteFailed,
            (text) => showToast(text, 'danger'),
          )
        }
      >
        {campaign && <>{formatMessage(d.remove.inCampaign, values)} </>}
        {d.remove.text}
      </ConfirmDialog>
    );
  }

  const take = async (): Promise<string | null> => {
    const chosen = campaigns.find((entry) => entry.id === target);
    if (!chosen) return null;
    const keys = await ensureCampaignKeys(chosen.id, identity);
    if (!keys.keys.campaign || !keys.state.dmPublicKeys) {
      setNote({ tone: 'info', text: keys.keys.campaign ? dictionary.characters.errors.campaignKeysMissing : tc.waitingForKey });
      return null;
    }
    await assignCharacter(record, keys, identity);
    return formatMessage(tc.assigned, { campaign: chosen.title });
  };
  const waits = campaigns.some((entry) => entry.id === target && entry.approvesAll && !entry.leads);
  return (
    <Dialog
      open
      size="sm"
      title={d.chooseCampaign}
      onClose={onClose}
      closeLabel={dictionary.ui.close}
    >
      <div className="space-y-4 pb-2">
        {campaigns.length === 0 ? (
          <p className="text-sm">{tc.noCampaigns}</p>
        ) : (
          <>
            <p className="text-sm">{formatMessage(d.take.text, values)}</p>
            <div role="radiogroup" aria-label={d.chooseCampaign} className="realm-start-choice grid gap-2">
              {campaigns.map((entry) => (
                <OptionCard
                  key={entry.id}
                  title={entry.title}
                  description={entry.leads ? d.youLead : d.youPlay}
                  media={<CampaignPicture picture={entry.picture} />}
                  checked={target === entry.id}
                  disabled={busy}
                  onSelect={() => setTarget(entry.id)}
                />
              ))}
            </div>
          </>
        )}
        {waits && <p className="text-sm">{formatMessage(d.take.approval, values)}</p>}
        {note && <Alert tone={note.tone}>{note.text}</Alert>}
        {campaigns.length > 0 && (
          <div className="flex flex-col items-center gap-1 pt-1">
            <Button variant="primary" className="w-full max-w-80" busy={busy} disabled={target === null || busy} onClick={() => void run(take, tc.assignFailed, (text) => setNote({ tone: 'danger', text }))}>
              {d.take.confirm}
            </Button>
            <Button variant="ghost" disabled={busy} onClick={onClose}>
              {d.take.cancel}
            </Button>
          </div>
        )}
      </div>
    </Dialog>
  );
}
