/**
 * DM roles hand their own character of a campaign to another member, park it
 * in reserve for a later player or take it out of reserve, from the roster
 * (players page and dashboard; plans 20261214_plan_character_handover.md and
 * 20261215_plan_homebrew_mechanics_and_reserve.md, G). The handover runs in
 * this browser (characters/handover.ts): section and inventory keys are
 * wrapped for the new owner, whose keys are checked against the keys this
 * browser pinned before (keyTrust.ts).
 */
import { useEffect, useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import SelectField from '../base/SelectField';
import Icon from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characters';
import type { Identity } from '../../lib/crypto/identity';
import { keyTrust } from '../../lib/crypto/keyTrust';
import { ensureCampaignKeys } from '../../lib/campaign/keys';
import { fetchMemberKeys, type MemberKeys } from '../../lib/campaign/memberKeys';
import { CharacterApiError, fetchOwnCharacter } from '../../lib/characters/client';
import { handOverCharacter, setCharacterReserve } from '../../lib/characters/handover';
import type { CharacterRecord } from '../../lib/characters/wire';
import { formatMessage } from '../../lib/ui/format';
import { canBringCharacters } from '../../lib/rbac';
import { showToast, showUndoToast } from '../../lib/ui/toast';

type Labels = TranslationDictionary['characters']['handover'];

const failure = (err: unknown, fallback: string) => (err instanceof CharacterApiError && err.status !== 500 && err.status !== 422 ? err.message : fallback);

/**
 * Parks a character in reserve or takes it out again; the toast takes it
 * back. `onDone` reloads the list.
 */
export async function changeReserve(characterId: string, campaignId: string, reserve: boolean, labels: Labels, onDone: () => void): Promise<void> {
  const apply = (value: boolean) => setCharacterReserve(characterId, value ? campaignId : null);
  try {
    await apply(reserve);
    onDone();
    showUndoToast(reserve ? labels.reserved : labels.unreserved, async () => {
      try {
        await apply(!reserve);
        onDone();
      } catch (err) {
        console.error('[characters] Taking back the reserve change failed:', err);
        showToast(failure(err, labels.reserveFailed), 'danger');
      }
    });
  } catch (err) {
    console.error('[characters] Changing the reserve failed:', err);
    showToast(failure(err, labels.reserveFailed), 'danger');
  }
}

interface HandoverDialogProps {
  /** The character to hand over; null while the dialog is closed */
  characterId: string | null;
  onClose: () => void;
  identity: Identity;
  campaignId: string;
  /** After the handover: the character belongs to someone else now */
  onDone: () => void;
  dictionary: TranslationDictionary;
}

export default function HandoverDialog({ characterId, onClose, identity, campaignId, onDone, dictionary }: HandoverDialogProps) {
  const t = dictionary.characters.handover;
  const open = characterId !== null;
  const [members, setMembers] = useState<MemberKeys[] | null>(null);
  const [record, setRecord] = useState<CharacterRecord | null>(null);
  const [choice, setChoice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!characterId) return;
    let active = true;
    setRecord(null);
    setError(null);
    setChoice('');
    // The own record with its owner grants; the roster only has the campaign's view
    Promise.all([fetchOwnCharacter(characterId), members ? Promise.resolve(members) : fetchMemberKeys(campaignId)])
      .then(([own, list]) => {
        if (!active) return;
        const others = list.filter((member) => member.userId !== identity.userId && canBringCharacters(member.role));
        setMembers(others);
        setChoice((current) => current || (others[0] ? others[0].userId : ''));
        if (!own || own.campaignId !== campaignId || own.rekeyRequired || own.status !== 'complete') setError(t.failed);
        else setRecord(own);
      })
      .catch((err) => {
        console.error('[characters] Loading the handover failed:', err);
        if (active) setError(t.failed);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- members are loaded once and kept
  }, [characterId, campaignId, identity.userId, t.failed]);

  const options = useMemo(
    () =>
      (members ?? []).map((member) => ({
        value: member.userId,
        label: formatMessage(member.role === 'player' ? t.playerOption : t.memberOption, { name: member.name }),
      })),
    [members, t],
  );

  const confirm = async () => {
    setError(null);
    const member = members?.find((entry) => entry.userId === choice);
    if (!member || !record) return;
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
      showToast(formatMessage(t.handedOver, { name: member.name }));
      onDone();
      onClose();
    } catch (err) {
      console.error('[characters] Handing over failed:', err);
      setError(failure(err, t.failed));
    } finally {
      setBusy(false);
    }
  };

  const loading = members === null || (record === null && !error);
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
          <Button variant="primary" size="sm" icon="user-check" busy={busy} disabled={busy || !record || !choice} onClick={() => void confirm()}>
            {busy ? t.working : t.confirm}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {loading && !error ? (
          <Icon name="loader" className="animate-spin text-fg-faint" />
        ) : (
          options.length > 0 && <SelectField label={t.recipient} value={choice} options={options} onChange={setChoice} disabled={busy} />
        )}
        {members !== null && members.length === 0 && <p className="text-xs text-fg-muted">{t.noMembers}</p>}
        {error && <Alert tone="danger">{error}</Alert>}
      </div>
    </Dialog>
  );
}
