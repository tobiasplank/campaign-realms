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
import { PlaceholderRows } from '../base/Placeholder';
import { ChoiceList, ChoiceRow } from './wizard/choice';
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
import { campaignPlayersPath } from '../../lib/campaign/paths';
import { fetchOwnCharacter } from '../../lib/characters/client';
import { handOverCharacter } from '../../lib/characters/handover';
import type { CharacterRecord } from '../../lib/characters/wire';
import { formatMessage } from '../../lib/ui/format';
import { shownRole } from '../../lib/campaign/roles';
import { canBringCharacters } from '../../lib/rbac';
import { showToast } from '../../lib/ui/toast';

interface Recipient extends MemberKeys {
  /** Only those whose keys this browser may trust can be chosen */
  state: 'ready' | 'missing' | 'changed';
}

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
  campaignPublicId: string;
  /** After the handover: the character belongs to someone else now */
  onDone: () => void;
  dictionary: TranslationDictionary;
}

/** What can be chosen besides a member */
const RESERVE = 'reserve';
const NPC = 'npc';

export default function HandoverDialog({ characterId, name, reserve, onClose, onConvert, identity, campaignId, campaignPublicId, onDone, dictionary }: HandoverDialogProps) {
  const t = dictionary.handover;
  const [members, setMembers] = useState<Recipient[] | null>(null);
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
    Promise.all([fetchOwnCharacter(characterId), members ? Promise.resolve<MemberKeys[]>(members) : fetchMemberKeys(campaignId)])
      .then(([own, list]) => {
        if (!active) return;
        const trust = keyTrust(identity.userId);
        const others = list
          .filter((member) => member.userId !== identity.userId && canBringCharacters(member.role))
          .map((member) => ({ ...member, state: !member.publicKeys ? ('missing' as const) : trust.observe(member.userId, member.publicKeys) === 'changed' ? ('changed' as const) : ('ready' as const) }));
        setMembers(others);
        setChoice((current) => current || (others.find(({ state }) => state === 'ready')?.userId ?? RESERVE));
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

  const confirm = async () => {
    setError(null);
    if (choice === NPC) return onConvert();
    if (choice === RESERVE) {
      onClose();
      return changeReserve(characterId, campaignId, !reserve, dictionary.characters.handover, onDone);
    }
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
      setError(handoverError(err, t.failed));
    } finally {
      setBusy(false);
    }
  };

  const receiver = members?.find((member) => member.userId === choice);
  const question = formatMessage(t.recipient, { name });
  const state = { ready: t.ready, missing: t.noKeys, changed: t.changedKeys };
  const hint = { ready: undefined, missing: t.noKeysHint, changed: t.changedKeysHint };
  const label = receiver ? formatMessage(t.confirm, { name: receiver.name }) : choice === NPC ? t.toNpc : reserve ? t.unreserve : t.confirmReserve;
  return (
    <Dialog open size="sm" title={formatMessage(t.title, { name })} onClose={() => !busy && onClose()} closeLabel={dictionary.ui.close}>
      <div className="space-y-3 pb-3">
        {members === null && !error && <PlaceholderRows count={3} />}
        {members !== null && (
          <>
            {members.length === 0 && (
              <p className="text-sm text-fg-secondary">
                {t.noMembers} {t.invite}
              </p>
            )}
            <ChoiceList label={question} role="radio">
              {members.map((member) => (
                <ChoiceRow
                  key={member.userId}
                  role="radio"
                  title={member.role ? formatMessage(t.memberOption, { name: member.name, role: dictionary.roles[shownRole(member.role)] }) : member.name}
                  text={state[member.state]}
                  hint={hint[member.state]}
                  checked={choice === member.userId}
                  disabled={busy || member.state !== 'ready'}
                  onSelect={() => setChoice(member.userId)}
                  end={
                    member.state === 'changed' && (
                      <a className="realm-btn realm-btn--ghost realm-btn--sm" href={`${campaignPlayersPath(campaignPublicId)}?tab=fingerprints`} aria-label={formatMessage(t.checkOf, { name: member.name })}>
                        {t.check}
                      </a>
                    )
                  }
                />
              ))}
              <ChoiceRow role="radio" title={reserve ? t.unreserve : t.reserve} text={reserve ? t.unreserveHint : t.reserveHint} checked={choice === RESERVE} disabled={busy} onSelect={() => setChoice(RESERVE)} />
              <ChoiceRow role="radio" title={t.toNpc} text={t.toNpcHint} checked={choice === NPC} disabled={busy} onSelect={() => setChoice(NPC)} />
            </ChoiceList>
            {receiver && (
              <Alert icon="key" title={t.afterwards}>
                {t.belongs}
              </Alert>
            )}
          </>
        )}
        {error && (receiver || members === null) && <Alert tone="danger">{error}</Alert>}
        <div className="flex flex-col items-center gap-1 pt-1">
          <Button variant="primary" className="w-full max-w-80" busy={busy} disabled={busy || !choice || (receiver !== undefined && !record)} onClick={() => void confirm()}>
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
