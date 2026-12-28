/**
 * Dashboard character cards (plan section 6.10). The server only knows ids,
 * status and campaign; name, class, level and portrait come from the `card`
 * section, decrypted here. Damaged cards are shown as such, never in part.
 */
import { useEffect, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import ConfirmButton from '../base/ConfirmButton';
import Icon from '../base/Icon';
import OptionCard from '../base/OptionCard';
import IdentityGate from '../identity/IdentityGate';
import PortraitImage from './PortraitImage';
import RekeyNotice from './RekeyNotice';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/characterWizard';
import '../../i18n/parts/characters';
import '../../i18n/parts/dashboards';
import '../../i18n/parts/identity';
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../../lib/ui/format';
import { campaignPath } from '../../lib/campaign/invites';
import { characterEditPath, characterPath } from '../../lib/characters/paths';
import { assignCharacter, CharacterApiError, duplicateCharacter, fetchOwnCharacters, openOwnSection, rekeyCharacter, type SectionValues } from '../../lib/characters/client';
import { ensureCampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import type { CharacterRecord } from '../../lib/characters/wire';
import { useRealtime } from '../../lib/realtime/useRealtime';

export interface CampaignLink {
  id: string;
  title: string;
  publicId: string;
  /** Players and DM roles may bring characters; guests can't */
  canBringCharacters: boolean;
}

interface CharacterCardsProps {
  lang: Locale;
  userId: string;
  records: CharacterRecord[];
  /** Null when they could not be loaded: the cards then neither name one nor offer to join one */
  campaigns: CampaignLink[] | null;
}

type Message = { tone: 'success' | 'danger' | 'info'; text: string };

type CardState = { kind: 'loading' } | { kind: 'missing' } | { kind: 'damaged' } | { kind: 'ready'; card: SectionValues['card']; rollback: boolean };

function CharacterCard({
  record,
  identity,
  campaign,
  campaigns,
  dictionary,
  onMessage,
}: {
  record: CharacterRecord;
  identity: Identity;
  campaign: CampaignLink | null;
  campaigns: CampaignLink[] | null;
  dictionary: TranslationDictionary;
  onMessage: (message: Message) => void;
}) {
  const t = dictionary.characters.card;
  const tc = dictionary.characters.campaign;
  const [state, setState] = useState<CardState>({ kind: 'loading' });
  const [busy, setBusy] = useState<'duplicate' | 'assign' | 'remove' | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [target, setTarget] = useState<string | null>(null);

  useEffect(() => {
    void openOwnSection(record.id, 'card', record.sections.card, identity).then((result) => {
      if (result.ok) setState({ kind: 'ready', card: result.value, rollback: result.rollback });
      else setState({ kind: result.reason });
    });
  }, [record, identity]);

  const href = record.status === 'complete' ? characterPath(record.publicId) : characterEditPath(record.publicId);
  const card = state.kind === 'ready' ? state.card : null;
  const name = card?.name ?? t.unnamed;

  const serverMessage = (err: unknown, fallback: string) =>
    err instanceof CharacterApiError && err.status !== 500 && err.status !== 422 ? err.message : fallback;

  const duplicate = async () => {
    setBusy('duplicate');
    try {
      const copy = await duplicateCharacter(record, identity, (value) => formatMessage(t.copyName, { name: value }));
      window.location.assign(characterPath(copy.publicId));
    } catch (err) {
      onMessage({ tone: 'danger', text: serverMessage(err, t.duplicateFailed) });
      setBusy(null);
    }
  };

  const assign = async () => {
    const chosen = campaigns?.find((entry) => entry.id === target);
    if (!chosen) return;
    setBusy('assign');
    try {
      const keys = await ensureCampaignKeys(chosen.id, identity);
      if (!keys.keys.campaign || !keys.state.dmPublicKeys) {
        onMessage({ tone: 'info', text: keys.keys.campaign ? dictionary.characters.errors.campaignKeysMissing : tc.waitingForKey });
        setBusy(null);
        return;
      }
      await assignCharacter(record, keys, identity);
      window.location.reload();
    } catch (err) {
      onMessage({ tone: 'danger', text: serverMessage(err, tc.assignFailed) });
      setBusy(null);
    }
  };

  const remove = async () => {
    setBusy('remove');
    try {
      await rekeyCharacter(record, identity);
      window.location.reload();
    } catch (err) {
      onMessage({ tone: 'danger', text: serverMessage(err, tc.removeFailed) });
      setBusy(null);
    }
  };

  const targets = (campaigns ?? []).filter((entry) => entry.canBringCharacters);
  const canAssign = campaigns !== null && !record.campaignId && !record.rekeyRequired && record.status === 'complete' && state.kind === 'ready';

  return (
    <article className="relative flex flex-col gap-3 p-4 rounded-xl border border-line realm-surface hover:border-line-accent transition-colors">
      <div className="flex items-start gap-3">
        <PortraitImage portrait={card?.portrait ?? null} art={card?.art} alt={formatMessage(dictionary.characterWizard.detailsStep.portraitAlt, { name })} className="w-14 h-14 shrink-0" />
        <div className="min-w-0 flex-1">
          <a href={href} className="block font-serif font-bold text-lg text-fg hover:text-brand truncate after:absolute after:inset-0">
            {state.kind === 'loading' ? <Icon name="loader" className="animate-spin text-fg-faint" /> : name}
          </a>
          {card && (
            <p className="text-xs text-fg-muted truncate">
              {[card.speciesLabel, card.classLabel, formatMessage(t.level, { level: card.level })].filter(Boolean).join(' · ')}
            </p>
          )}
        </div>
        {record.status !== 'complete' && (
          <span className="shrink-0 text-2xs px-2 py-0.5 rounded border border-warning-line text-warning bg-warning-surface">{t.draft}</span>
        )}
        {record.reserveCampaignId && (
          <span className="shrink-0 text-2xs px-2 py-0.5 rounded border border-line-gold text-gold bg-surface-sunken">{dictionary.characters.handover.reserveTag}</span>
        )}
      </div>

      {state.kind === 'damaged' && !record.handoverFrom && <p className="text-2xs text-danger">{t.damaged}</p>}
      {state.kind === 'ready' && state.rollback && <p className="text-2xs text-warning">{t.rollback}</p>}
      {record.rekeyRequired && (
        <div className="relative z-10">
          <RekeyNotice record={record} identity={identity} labels={tc} handoverLabels={dictionary.characters.handover} />
        </div>
      )}

      {choosing && (
        <div className="relative z-10 space-y-2 pt-2 border-t border-line-subtle">
          <p className="text-xs font-semibold text-fg-secondary">{tc.choose}</p>
          {targets.length === 0 ? (
            <p className="text-2xs text-fg-muted">{tc.noCampaigns}</p>
          ) : (
            <div role="radiogroup" aria-label={tc.choose} className="grid gap-2">
              {targets.map((entry) => (
                <OptionCard key={entry.id} title={entry.title} icon="castle" checked={target === entry.id} onSelect={() => setTarget(entry.id)} />
              ))}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" disabled={busy !== null} onClick={() => setChoosing(false)}>
              {tc.cancel}
            </Button>
            <Button variant="primary" size="sm" icon="plus" busy={busy === 'assign'} disabled={!target || busy !== null} onClick={() => void assign()}>
              {busy === 'assign' ? tc.assigning : tc.confirm}
            </Button>
          </div>
        </div>
      )}

      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line-subtle text-xs text-fg-muted">
        {campaign ? (
          <span className="group flex items-center gap-1 min-w-0">
            <a href={campaignPath(campaign.publicId)} className="flex items-center gap-1.5 min-h-6 truncate hover:text-fg">
              <Icon name="castle" />
              {campaign.title}
            </a>
            <ConfirmButton
              variant="ghost"
              size="sm"
              icon="link-off"
              ariaLabel={tc.remove}
              confirmLabel={tc.removeConfirm}
              busy={busy === 'remove'}
              disabled={busy !== null || state.kind !== 'ready'}
              onConfirm={remove}
              className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
            >
              {busy === 'remove' ? tc.removing : ''}
            </ConfirmButton>
          </span>
        ) : canAssign && !choosing ? (
          <Button variant="ghost" size="sm" icon="plus" disabled={busy !== null} onClick={() => setChoosing(true)}>
            {tc.add}
          </Button>
        ) : (
          <span className="flex items-center gap-1.5">
            <Icon name={campaigns || !record.campaignId ? 'link-off' : 'castle'} />
            {campaigns || !record.campaignId ? dictionary.dashboard.unassignedCharacter : dictionary.dashboard.unreadCampaign}
          </span>
        )}
        <Button variant="ghost" size="sm" icon="files" busy={busy === 'duplicate'} disabled={state.kind !== 'ready' || busy !== null} onClick={() => void duplicate()}>
          {busy === 'duplicate' ? t.duplicating : t.duplicate}
        </Button>
      </div>
    </article>
  );
}

const CARD_TABLES = ['characters', 'character_key_grants', 'campaign_members'] as const;

export default function CharacterCards({ lang, userId, records: initialRecords, campaigns }: CharacterCardsProps) {
  const dictionary = getTranslations(lang);
  const [message, setMessage] = useState<Message | null>(null);
  const [records, setRecords] = useState(initialRecords);

  // Assignments, removals and re-encryption from other devices or DMs (phase F3).
  useRealtime(null, CARD_TABLES, () => {
    fetchOwnCharacters()
      .then(setRecords)
      .catch((err) => console.error('[characters] Reloading characters failed:', err));
  }, { throttleMs: 1500 });
  const byId = new Map((campaigns ?? []).map((campaign) => [campaign.id, campaign]));
  // Characters a DM role parked in reserve are grouped by campaign, so they don't read as their own characters
  const reserveCampaigns = [...new Set(records.flatMap((record) => (record.reserveCampaignId ? [record.reserveCampaignId] : [])))];
  const reserveHeading = (campaignId: string) => {
    const title = byId.get(campaignId)?.title;
    return title ? formatMessage(dictionary.characters.handover.reserveOf, { campaign: title }) : dictionary.characters.handover.reserveGroup;
  };
  const grid = (list: CharacterRecord[], identity: Identity) => (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
      {list.map((record) => (
        <CharacterCard
          key={record.id}
          record={record}
          identity={identity}
          campaign={record.campaignId ? (byId.get(record.campaignId) ?? null) : null}
          campaigns={campaigns}
          dictionary={dictionary}
          onMessage={setMessage}
        />
      ))}
    </div>
  );
  return (
    <IdentityGate userId={userId} labels={dictionary.identity} compact>
      {(identity) => (
        <div className="space-y-4">
          {message && <Alert tone={message.tone}>{message.text}</Alert>}
          {grid(records.filter((record) => !record.reserveCampaignId), identity)}
          {reserveCampaigns.map((campaignId) => (
            <section key={campaignId} className="space-y-3">
              <h2 className="flex items-center gap-2 font-serif text-lg font-bold text-heading">
                <Icon name="reserve" className="text-gold" />
                {reserveHeading(campaignId)}
              </h2>
              {grid(
                records.filter((record) => record.reserveCampaignId === campaignId),
                identity,
              )}
            </section>
          ))}
        </div>
      )}
    </IdentityGate>
  );
}
