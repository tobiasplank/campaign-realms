/**
 * The member's characters on the page after signing in (plan section 6.10;
 * redesign, plan 20261230_plan_redesign_foundation.md, stage 3): portrait,
 * name, class and campaign, everything else in the menu. The server only
 * knows ids, status and campaign; name, class, level and portrait come from
 * the `card` section, decrypted here. Damaged cards are shown as such, never
 * in part. Names go on to the other parts of the page (`tellOwnName`).
 */
import { useEffect, useState } from 'react';
import ActionMenu, { type ActionMenuItem } from '../base/ActionMenu';
import Alert from '../base/Alert';
import { later } from '../base/Later';
import { PlaceholderBar } from '../base/Placeholder';
import IdentityGate from '../identity/IdentityGate';
import PortraitImage from './PortraitImage';
import RekeyNotice from './RekeyNotice';
import type { CharacterQuestion } from './CharacterDialogs';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/characters';
import '../../i18n/parts/dashboards';
import '../../i18n/parts/identity';
import type { TranslationDictionary } from '../../i18n/en';
import { characterCheckpointsPath, characterEditPath, characterPath } from '../../lib/characters/paths';
import { CharacterApiError, duplicateCharacter, fetchOwnCharacters, openOwnSection, type SectionValues } from '../../lib/characters/client';
import { tellOwnName } from '../../lib/characters/ownNames';
import type { BannerPreset } from '../../lib/art';
import type { CharacterRecord } from '../../lib/characters/wire';
import type { ImageCrop } from '../../lib/images/crop';
import type { Identity } from '../../lib/crypto/identity';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { formatMessage } from '../../lib/ui/format';
import '../../styles/start.css';

const CharacterDialogs = later(() => import('./CharacterDialogs'));

export interface CampaignLink {
  id: string;
  title: string;
  publicId: string;
  /** Players and DM roles may bring characters; guests can't */
  canBringCharacters: boolean;
  /** The member is a DM there */
  leads: boolean;
  /** Every sheet of a player waits for an approval */
  approvesAll: boolean;
  picture: { url: string; crop: ImageCrop | null } | BannerPreset;
}

interface CharacterCardsProps {
  lang: Locale;
  userId: string;
  records: CharacterRecord[];
  /** Null when they could not be loaded: the cards then neither name one nor offer to join one */
  campaigns: CampaignLink[] | null;
}

type Message = { tone: 'success' | 'danger' | 'info'; text: string };

type CardState =
  | { kind: 'loading' }
  | { kind: 'ready'; card: SectionValues['card']; rollback: boolean }
  | { kind: 'missing' }
  | { kind: 'damaged' };

/** What a server says about a request that failed, where it helps; otherwise our own sentence */
export const characterError = (err: unknown, fallback: string): string => (err instanceof CharacterApiError && err.status !== 500 && err.status !== 422 ? err.message : fallback);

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
  onMessage: (message: Message | null) => void;
}) {
  const t = dictionary.characters.card;
  const d = dictionary.dashboard;
  const [state, setState] = useState<CardState>({ kind: 'loading' });
  const [copying, setCopying] = useState(false);
  const [question, setQuestion] = useState<CharacterQuestion | null>(null);

  useEffect(() => {
    let current = true;
    void openOwnSection(record.id, 'card', record.sections.card, identity).then((result) => {
      if (!current) return;
      if (!result.ok) return setState({ kind: result.reason });
      setState({ kind: 'ready', card: result.value, rollback: result.rollback });
      if (result.value.name) tellOwnName(record.id, result.value.name);
    });
    return () => {
      current = false;
    };
  }, [record, identity]);

  const draft = record.status !== 'complete';
  const card = state.kind === 'ready' ? state.card : null;
  const name = card?.name || t.unnamed;

  const duplicate = async () => {
    setCopying(true);
    onMessage(null);
    try {
      const copy = await duplicateCharacter(record, identity, (value) => formatMessage(t.copyName, { name: value }));
      window.location.assign(characterPath(copy.publicId));
    } catch (err) {
      console.error('[characters] Copying a character failed:', err instanceof CharacterApiError ? err.status : 'unknown');
      onMessage({ tone: 'danger', text: characterError(err, t.duplicateFailed) });
      setCopying(false);
    }
  };

  const canAssign = campaigns !== null && !record.campaignId && !record.rekeyRequired && !draft && state.kind === 'ready';
  const items: ActionMenuItem[] = [
    { id: 'edit', label: draft ? d.finish : t.edit, icon: 'pencil', href: characterEditPath(record.publicId) },
    ...(canAssign ? [{ id: 'take', label: d.actions.take, icon: 'castle' as const, onSelect: () => setQuestion('take') }] : []),
    ...(campaign ? [{ id: 'leave', label: d.actions.leave, icon: 'log-out' as const, disabled: state.kind !== 'ready', onSelect: () => setQuestion('leave') }] : []),
    { id: 'duplicate', label: t.duplicate, icon: 'files', disabled: state.kind !== 'ready', onSelect: () => void duplicate() },
    { id: 'checkpoints', label: t.checkpoints, icon: 'history', href: characterCheckpointsPath(record.publicId) },
    { id: 'delete', label: t.delete, icon: 'trash', tone: 'danger', separated: true, onSelect: () => setQuestion('delete') },
  ];
  const kind = card ? [card.classLabel, draft ? null : formatMessage(t.level, { level: card.level }).replace(' ', '\u00a0')].filter(Boolean).join(', ') : '';
  const where = record.campaignId ? (campaign?.title ?? d.unreadCampaign) : d.noCampaign;

  return (
    <li className="realm-start-character">
      <a href={draft ? characterEditPath(record.publicId) : characterPath(record.publicId)} className="realm-start-character__link">
        <PortraitImage portrait={card?.portrait ?? null} art={card?.art} alt="" className="realm-start-character__picture" />
        <span className="min-w-0">
          {state.kind === 'loading' ? (
            <>
              <span className="sr-only">{d.checking}</span>
              <PlaceholderBar className="h-5 w-32" />
            </>
          ) : (
            <span className="realm-picture-rows__name">{name}</span>
          )}
          {kind && <span className="block text-xs">{kind}</span>}
          {!record.reserveCampaignId && (draft ? <strong className="block text-2xs text-warning">{d.draft}</strong> : <span className="realm-picture-rows__detail">{where}</span>)}
        </span>
      </a>
      <ActionMenu label={formatMessage(d.actions.menu, { name })} items={items} busy={copying} />
      {draft ? (
        <a href={characterEditPath(record.publicId)} className="realm-btn realm-start-character__way">
          {d.finish}
        </a>
      ) : (
        canAssign && (
          <button type="button" className="realm-btn realm-start-character__way" aria-haspopup="dialog" onClick={() => setQuestion('take')}>
            {d.chooseCampaign}
          </button>
        )
      )}
      {(record.rekeyRequired || (state.kind === 'damaged' && !record.handoverFrom) || (state.kind === 'ready' && state.rollback)) && (
        <div className="realm-start-character__note">
          {state.kind === 'damaged' && !record.handoverFrom && <p className="text-danger">{t.damaged}</p>}
          {state.kind === 'ready' && state.rollback && (
            <Alert tone="warning" title={t.rollbackTitle} action={<a className="realm-btn realm-btn--sm" href={characterCheckpointsPath(record.publicId)}>{t.rollbackCheck}</a>}>
              {t.rollback}
            </Alert>
          )}
          <RekeyNotice record={record} identity={identity} labels={dictionary.characters.campaign} handoverLabels={dictionary.characters.handover} />
        </div>
      )}
      {question && (
        <CharacterDialogs
          question={question}
          dictionary={dictionary}
          record={record}
          identity={identity}
          name={name}
          portrait={card?.portrait ?? null}
          campaign={campaign}
          campaigns={(campaigns ?? []).filter((entry) => entry.canBringCharacters)}
          onClose={() => setQuestion(null)}
        />
      )}
    </li>
  );
}

/** Rows in the size of what comes, while the keys are looked up */
function Waiting({ count }: { count: number }) {
  return (
    <ul className="realm-start-characters realm-surface realm-list-rule" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <li key={index} className="realm-start-character">
          <span className="realm-start-character__link">
            <span className="realm-start-character__picture realm-placeholder" />
            <span className="space-y-2">
              <PlaceholderBar className="block h-5 w-32" />
              <PlaceholderBar className="block h-3 w-24" />
            </span>
          </span>
        </li>
      ))}
    </ul>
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
  const own = records.filter((record) => !record.reserveCampaignId);
  const list = (shown: CharacterRecord[], identity: Identity, labelledBy?: string) => (
    <ul className="realm-start-characters realm-surface realm-list-rule" aria-labelledby={labelledBy}>
      {shown.map((record) => (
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
    </ul>
  );
  return (
    <IdentityGate userId={userId} labels={dictionary.identity} compact quiet placeholder={<Waiting count={records.length} />}>
      {(identity) => (
        <div className="space-y-6">
          {message && <Alert tone={message.tone}>{message.text}</Alert>}
          {own.length > 0 && list(own, identity, 'start-characters')}
          {reserveCampaigns.map((campaignId) => (
            <section key={campaignId} className="space-y-2" aria-labelledby={`reserve-${campaignId}`}>
              <div className="flex flex-wrap items-baseline gap-x-4">
                <h3 id={`reserve-${campaignId}`} className="font-serif text-2xl font-medium text-heading">
                  {dictionary.dashboard.reserve}
                </h3>
                {byId.get(campaignId) && <span className="text-2xs text-fg-secondary">{byId.get(campaignId)?.title}</span>}
              </div>
              {list(records.filter((record) => record.reserveCampaignId === campaignId), identity, `reserve-${campaignId}`)}
              <p className="text-2xs text-fg-secondary">{dictionary.dashboard.reserveHint}</p>
            </section>
          ))}
        </div>
      )}
    </IdentityGate>
  );
}
