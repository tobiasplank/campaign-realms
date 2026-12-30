/**
 * DM roles hand their own character of a campaign to another member, park it
 * in reserve for a later player or take it out of reserve, from the roster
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
import Icon from '../base/Icon';
import { ChoiceList, ChoiceRow } from './wizard/choice';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/handover';
import type { Identity } from '../../lib/crypto/identity';
import { handoverError } from './changeReserve';
import { keyTrust } from '../../lib/crypto/keyTrust';
import { ensureCampaignKeys } from '../../lib/campaign/keys';
import { fetchMemberKeys, type MemberKeys } from '../../lib/campaign/memberKeys';
import { campaignPlayersPath } from '../../lib/campaign/paths';
import { fetchOwnCharacter } from '../../lib/characters/client';
import { handOverCharacter } from '../../lib/characters/handover';
import type { CharacterRecord } from '../../lib/characters/wire';
import { formatMessage } from '../../lib/ui/format';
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
  onClose: () => void;
  identity: Identity;
  campaignId: string;
  campaignPublicId: string;
  /** After the handover: the character belongs to someone else now */
  onDone: () => void;
  dictionary: TranslationDictionary;
}

export default function HandoverDialog({ characterId, name, onClose, identity, campaignId, campaignPublicId, onDone, dictionary }: HandoverDialogProps) {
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
        setChoice((current) => current || (others.find(({ state }) => state === 'ready')?.userId ?? ''));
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

  const chosen = members?.find((member) => member.userId === choice);
  const some = (state: Recipient['state']) => Boolean(members?.some((member) => member.state === state));
  const loading = members === null || (record === null && !error);
  const question = formatMessage(t.recipient, { name });
  return (
    <Dialog
      open
      title={formatMessage(t.title, { name })}
      onClose={() => !busy && onClose()}
      closeLabel={t.cancel}
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>
            {t.cancel}
          </Button>
          <Button variant="primary" size="sm" icon="user-check" busy={busy} disabled={busy || !record || !choice} onClick={() => void confirm()}>
            {busy ? t.working : chosen ? formatMessage(t.confirmTo, { name: chosen.name }) : t.confirm}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {loading && !error ? (
          <Icon name="loader" className="animate-spin text-fg-faint" />
        ) : (
          members !== null &&
          members.length > 0 && (
            <>
              <h3 className="font-serif text-xl font-medium text-heading">{question}</h3>
              <ChoiceList label={question} role="radio">
                {members.map((member) => (
                  <ChoiceRow
                    key={member.userId}
                    role="radio"
                    title={formatMessage(member.role === 'player' ? t.playerOption : t.memberOption, { name: member.name })}
                    text={{ ready: t.ready, missing: t.noKeys, changed: t.changedKeys }[member.state]}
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
              </ChoiceList>
              {some('missing') && <p className="text-xs text-fg-secondary">{t.noKeysHint}</p>}
              {some('changed') && <p className="text-xs text-fg-secondary">{t.changedKeysHint}</p>}
              <Alert icon="key" title={t.afterwards}>
                {t.text}
              </Alert>
            </>
          )
        )}
        {members !== null && members.length === 0 && (
          <p className="text-sm text-fg-secondary">
            {t.noMembers} {t.invite}
          </p>
        )}
        {error && <Alert tone="danger">{error}</Alert>}
      </div>
    </Dialog>
  );
}
