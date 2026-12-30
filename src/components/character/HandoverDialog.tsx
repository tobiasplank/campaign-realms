/**
 * DM roles pass their own character of a campaign on: to another member, into
 * reserve for a later player or out of it, or to the NPCs (`onConvert` asks
 * in a window of its own), from the roster
 * (players page and dashboard; plans 20261214_plan_character_handover.md and
 * 20261215_plan_homebrew_mechanics_and_reserve.md, G). The handover runs in
 * this browser (characters/handover.ts): section and inventory keys are
 * wrapped for the new owner, whose keys are checked against the keys this
 * browser pinned before (keyTrust.ts).
 */
import { useEffect, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import ChoiceRows from '../base/ChoiceRows';
import { PlaceholderRows } from '../base/Placeholder';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import '../../i18n/parts/crowns';
import '../../i18n/parts/handover';
import type { Identity } from '../../lib/crypto/identity';
import { changeReserve, handoverError } from './changeReserve';
import { keyTrust } from '../../lib/crypto/keyTrust';
import { ensureCampaignKeys } from '../../lib/campaign/keys';
import { fetchMemberKeys, type MemberKeys } from '../../lib/campaign/memberKeys';
import { fetchOwnCharacter } from '../../lib/characters/client';
import { handOverCharacter } from '../../lib/characters/handover';
import type { CharacterRecord } from '../../lib/characters/wire';
import { formatMessage } from '../../lib/ui/format';
import { shownRole } from '../../lib/campaign/roles';
import { canBringCharacters } from '../../lib/rbac';
import { showToast } from '../../lib/ui/toast';

interface HandoverDialogProps {
  /** The character to hand over */
  characterId: string;
  name: string;
  /** It is parked in reserve now */
  reserve: boolean;
  onClose: () => void;
  onConvert: () => void;
  identity: Identity;
  campaignId: string;
  /** After the handover: the character belongs to someone else now */
  onDone: () => void;
  dictionary: TranslationDictionary;
}

/** What can be chosen besides a member */
const RESERVE = 'reserve';
const NPC = 'npc';

export default function HandoverDialog({ characterId, name, reserve, onClose, onConvert, identity, campaignId, onDone, dictionary }: HandoverDialogProps) {
  const t = dictionary.handover;
  const [members, setMembers] = useState<MemberKeys[] | null>(null);
  const [record, setRecord] = useState<CharacterRecord | null>(null);
  const [choice, setChoice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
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
        setChoice((current) => current || (others[0] ? others[0].userId : RESERVE));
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

  const options = [
    ...(members ?? []).map((member) => ({ value: member.userId, label: member.name, detail: member.role ? dictionary.roles[shownRole(member.role)] : undefined, disabled: busy })),
    { value: RESERVE, label: reserve ? t.unreserve : t.reserve, detail: reserve ? t.unreserveHint : t.reserveHint, disabled: busy },
    { value: NPC, label: t.toNpc, detail: t.toNpcHint, disabled: busy },
  ];
  const receiver = members?.find((entry) => entry.userId === choice);

  const confirm = async () => {
    setError(null);
    if (choice === NPC) return onConvert();
    if (choice === RESERVE) {
      onClose();
      return changeReserve(characterId, campaignId, !reserve, dictionary.characters.handover, onDone);
    }
    const member = receiver;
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
      setError(handoverError(err, t.failed));
    } finally {
      setBusy(false);
    }
  };

  const label = receiver ? formatMessage(t.confirm, { name: receiver.name }) : choice === NPC ? t.toNpc : reserve ? t.unreserve : t.confirmReserve;
  return (
    <Dialog open size="sm" title={formatMessage(t.title, { name })} description={t.text} onClose={() => !busy && onClose()} closeLabel={dictionary.ui.close}>
      <div className="space-y-4 pb-3">
        {members === null && !error ? <PlaceholderRows count={3} /> : <ChoiceRows label={t.recipient} hideLabel value={choice} onChange={setChoice} options={options} />}
        {receiver && <p className="text-xs text-fg-secondary">{t.belongs}</p>}
        {error && (receiver || members === null) && <Alert tone="danger">{error}</Alert>}
        <div className="flex flex-col items-center gap-1 pt-1">
          <Button variant="primary" className="w-full max-w-80" busy={busy} disabled={!choice || (receiver !== undefined && !record)} onClick={() => void confirm()}>
            {label}
          </Button>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t.cancel}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
