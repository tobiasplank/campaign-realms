/**
 * A DM role hands their own character of a campaign to another member, parks
 * it in reserve for a later player or takes it out of reserve (plan
 * 20261214_plan_character_handover.md). The handover itself runs in this
 * browser (characters/handover.ts): section and inventory keys are wrapped
 * for the new owner, whose keys are checked against the keys this browser
 * pinned before (keyTrust.ts).
 */
import { useEffect, useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import SelectField from '../base/SelectField';
import Icon from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import type { Identity } from '../../lib/crypto/identity';
import { keyTrust } from '../../lib/crypto/keyTrust';
import { ensureCampaignKeys } from '../../lib/campaign/keys';
import { fetchMemberKeys, type MemberKeys } from '../../lib/campaign/memberKeys';
import { CharacterApiError } from '../../lib/characters/client';
import { handOverCharacter, setCharacterReserve } from '../../lib/characters/handover';
import type { CharacterRecord } from '../../lib/characters/wire';
import { formatMessage } from '../../lib/ui/format';
import { queueToast } from '../../lib/ui/toast';

type Choice = 'keep' | 'reserve' | `member:${string}`;

interface HandoverDialogProps {
  open: boolean;
  onClose: () => void;
  record: CharacterRecord;
  identity: Identity;
  campaignId: string;
  /** Where the former owner goes after the handover (the character is no longer theirs) */
  afterHandoverHref: string;
  dictionary: TranslationDictionary;
}

export default function HandoverDialog({ open, onClose, record, identity, campaignId, afterHandoverHref, dictionary }: HandoverDialogProps) {
  const t = dictionary.characters.handover;
  const reserved = record.reserveCampaignId === campaignId;
  const [members, setMembers] = useState<MemberKeys[] | null>(null);
  const [choice, setChoice] = useState<Choice>(reserved ? 'keep' : 'reserve');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || members) return;
    let active = true;
    fetchMemberKeys(campaignId)
      .then((list) => active && setMembers(list.filter((member) => member.userId !== identity.userId && member.role !== null && member.role !== 'guest')))
      .catch((err) => {
        console.error('[characters] Loading campaign members failed:', err);
        if (active) setError(t.failed);
      });
    return () => {
      active = false;
    };
  }, [open, members, campaignId, identity.userId, t.failed]);

  const options = useMemo(
    () => [
      reserved ? { value: 'keep' as Choice, label: t.keep } : { value: 'reserve' as Choice, label: t.reserve },
      ...(members ?? []).map((member) => ({
        value: `member:${member.userId}` as Choice,
        label: formatMessage(member.role === 'player' ? t.playerOption : t.memberOption, { name: member.name }),
      })),
    ],
    [members, reserved, t],
  );

  const failure = (err: unknown, fallback: string) =>
    err instanceof CharacterApiError && err.status !== 500 && err.status !== 422 ? err.message : fallback;

  const confirm = async () => {
    setError(null);
    if (choice === 'keep' || choice === 'reserve') {
      setBusy(true);
      try {
        await setCharacterReserve(record.id, choice === 'reserve' ? campaignId : null);
        queueToast(choice === 'reserve' ? t.reserved : t.unreserved);
        window.location.reload();
      } catch (err) {
        console.error('[characters] Changing the reserve failed:', err);
        setError(failure(err, t.reserveFailed));
        setBusy(false);
      }
      return;
    }
    const member = members?.find((entry) => `member:${entry.userId}` === choice);
    if (!member) return;
    if (!member.publicKeys) {
      setError(formatMessage(t.keysMissing, { name: member.name }));
      return;
    }
    if (keyTrust(identity.userId).observe(member.userId, member.publicKeys) === 'changed') {
      setError(formatMessage(t.keysChanged, { name: member.name }));
      return;
    }
    setBusy(true);
    try {
      const keys = await ensureCampaignKeys(campaignId, identity);
      await handOverCharacter(record, identity, keys, { userId: member.userId, publicKeys: member.publicKeys });
      queueToast(formatMessage(t.handedOver, { name: member.name }));
      window.location.assign(afterHandoverHref);
    } catch (err) {
      console.error('[characters] Handing over failed:', err);
      setError(failure(err, t.failed));
      setBusy(false);
    }
  };

  const chosenMember = choice.startsWith('member:');
  return (
    <Dialog
      open={open}
      title={t.title}
      description={t.text}
      onClose={() => !busy && onClose()}
      closeLabel={t.cancel}
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>
            {t.cancel}
          </Button>
          <Button variant="primary" size="sm" icon={chosenMember ? 'user-check' : 'hourglass'} busy={busy} disabled={busy || members === null} onClick={() => void confirm()}>
            {busy ? t.working : chosenMember ? t.confirm : choice === 'keep' ? t.confirmKeep : t.confirmReserve}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {members === null && !error ? (
          <Icon name="loader" className="animate-spin text-fg-faint" />
        ) : (
          <SelectField label={t.recipient} value={choice} options={options} onChange={setChoice} hint={chosenMember ? undefined : t.reserveHint} disabled={busy} />
        )}
        {members !== null && members.length === 0 && <p className="text-xs text-fg-muted">{t.noMembers}</p>}
        {error && <Alert tone="danger">{error}</Alert>}
      </div>
    </Dialog>
  );
}
