/**
 * Dashboard character cards (plan section 6.10). The server only knows ids,
 * status and campaign; name, class, level and portrait come from the `card`
 * section, decrypted here. Damaged cards are shown as such, never in part.
 */
import { useEffect, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Icon from '../base/Icon';
import IdentityGate from './IdentityGate';
import { PortraitImage } from './wizard/StepDetails';
import { getTranslations, type Locale } from '../../i18n';
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../../lib/ui/format';
import { campaignPath } from '../../lib/campaign/invites';
import { characterEditPath, characterPath } from '../../lib/characters/paths';
import { CharacterApiError, duplicateCharacter, openOwnSection, type SectionValues } from '../../lib/characters/client';
import type { Identity } from '../../lib/characters/identity';
import type { CharacterRecord } from '../../lib/characters/wire';

export interface CampaignLink {
  title: string;
  publicId: string;
}

interface CharacterCardsProps {
  lang: Locale;
  userId: string;
  records: CharacterRecord[];
  campaigns: Record<string, CampaignLink>;
}

type CardState = { kind: 'loading' } | { kind: 'missing' } | { kind: 'damaged' } | { kind: 'ready'; card: SectionValues['card']; rollback: boolean };

function CharacterCard({
  record,
  identity,
  campaign,
  dictionary,
  onDuplicated,
}: {
  record: CharacterRecord;
  identity: Identity;
  campaign: CampaignLink | null;
  dictionary: TranslationDictionary;
  onDuplicated: (message: { tone: 'success' | 'danger'; text: string }) => void;
}) {
  const t = dictionary.characters.card;
  const [state, setState] = useState<CardState>({ kind: 'loading' });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void openOwnSection(record.id, 'card', record.sections.card, identity).then((result) => {
      if (result.ok) setState({ kind: 'ready', card: result.value, rollback: result.rollback });
      else setState({ kind: result.reason });
    });
  }, [record, identity]);

  const href = record.status === 'complete' ? characterPath(record.publicId) : characterEditPath(record.publicId);
  const card = state.kind === 'ready' ? state.card : null;
  const name = card?.name ?? t.unnamed;

  const duplicate = async () => {
    setBusy(true);
    try {
      const copy = await duplicateCharacter(record, identity, (value) => formatMessage(t.copyName, { name: value }));
      window.location.assign(characterPath(copy.publicId));
    } catch (err) {
      onDuplicated({ tone: 'danger', text: err instanceof CharacterApiError && err.status === 413 ? err.message : t.duplicateFailed });
      setBusy(false);
    }
  };

  return (
    <article className="relative flex flex-col gap-3 p-4 rounded-xl border border-line bg-surface hover:border-line-accent transition-colors">
      <div className="flex items-start gap-3">
        <PortraitImage portrait={card?.portrait ?? null} alt={formatMessage(dictionary.characterWizard.detailsStep.portraitAlt, { name })} className="w-14 h-14 shrink-0" />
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
        <span className={`shrink-0 text-2xs px-2 py-0.5 rounded border ${record.status === 'complete' ? 'border-success-line text-success bg-success-surface' : 'border-warning-line text-warning bg-warning-surface'}`}>
          {record.status === 'complete' ? t.complete : t.draft}
        </span>
      </div>

      {state.kind === 'damaged' && <p className="text-2xs text-danger">{t.damaged}</p>}
      {state.kind === 'ready' && state.rollback && <p className="text-2xs text-warning">{t.rollback}</p>}

      <div className="relative z-10 flex items-center justify-between gap-2 pt-2 border-t border-line-subtle text-xs text-fg-muted">
        {campaign ? (
          <a href={campaignPath(campaign.publicId)} className="flex items-center gap-1.5 truncate hover:text-fg">
            <Icon name="castle" />
            {campaign.title}
          </a>
        ) : (
          <span className="flex items-center gap-1.5">
            <Icon name="link-off" />
            {dictionary.dashboard.unassignedCharacter}
          </span>
        )}
        <Button variant="ghost" size="sm" icon="files" busy={busy} disabled={state.kind !== 'ready'} onClick={() => void duplicate()}>
          {busy ? t.duplicating : t.duplicate}
        </Button>
      </div>
    </article>
  );
}

export default function CharacterCards({ lang, userId, records, campaigns }: CharacterCardsProps) {
  const dictionary = getTranslations(lang);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  return (
    <IdentityGate userId={userId} labels={dictionary.characters.identity} compact>
      {(identity) => (
        <div className="space-y-4">
          {message && <Alert tone={message.tone}>{message.text}</Alert>}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {records.map((record) => (
              <CharacterCard
                key={record.id}
                record={record}
                identity={identity}
                campaign={record.campaignId ? (campaigns[record.campaignId] ?? null) : null}
                dictionary={dictionary}
                onDuplicated={setMessage}
              />
            ))}
          </div>
        </div>
      )}
    </IdentityGate>
  );
}
