/**
 * Characters of a campaign with their approval status, for DM roles on the
 * campaign page (plan section 6.5). Names and status need the campaign keys,
 * so the list decrypts in the browser once the member's keys are unlocked.
 */
import { useEffect, useState } from 'react';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import IdentityGate from '../../identity/IdentityGate';
import { getTranslations, type Locale } from '../../../i18n';
import type { TranslationDictionary } from '../../../i18n/en';
import { formatMessage } from '../../../lib/ui/format';
import { loadIdentityState, type Identity } from '../../../lib/crypto/identity';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import { campaignCharacterPath } from '../../../lib/characters/paths';
import { approvalState, approvalTarget, openGrantedSection } from '../../../lib/characters/sharing';
import type { CampaignCharacterRecord } from '../../../lib/characters/wire';
import type { CharacterCardSection } from '../../../lib/rules/srd521/parse';

interface CampaignCharactersProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  campaignPublicId: string;
  records: CampaignCharacterRecord[];
}

type Status = 'draft' | 'pending' | 'approved' | 'changed' | 'selfApproved' | null;

interface Row {
  record: CampaignCharacterRecord;
  card: CharacterCardSection | null;
  status: Status;
}

const STATUS_STYLE: Record<Exclude<Status, null>, string> = {
  draft: 'border-line text-fg-muted bg-surface-sunken',
  pending: 'border-warning-line text-warning bg-warning-surface',
  changed: 'border-warning-line text-warning bg-warning-surface',
  approved: 'border-success-line text-success bg-success-surface',
  selfApproved: 'border-success-line text-success bg-success-surface',
};

async function openRows(records: CampaignCharacterRecord[], campaignId: string, identity: Identity): Promise<Row[]> {
  const keys = await ensureCampaignKeys(campaignId, identity);
  return Promise.all(
    records.map(async (record) => {
      const ownerKeys = record.owner.signingKeys;
      const [card, sheet] = await Promise.all([
        openGrantedSection(record.id, 'card', record.sections.card, ownerKeys, keys),
        openGrantedSection(record.id, 'sheet', record.sections.sheet, ownerKeys, keys),
      ]);
      let status: Status = null;
      if (record.status !== 'complete') status = 'draft';
      else if (sheet.ok) {
        const state = await approvalState(approvalTarget(record), sheet.plaintext);
        status = state.kind === 'approved' && state.selfApproved ? 'selfApproved' : state.kind;
      }
      return { record, card: card.ok ? card.value : null, status };
    }),
  );
}

function List({ rows, campaignPublicId, dictionary }: { rows: Row[]; campaignPublicId: string; dictionary: TranslationDictionary }) {
  const t = dictionary.characters.review;
  return (
    <ul className="divide-y divide-line-subtle">
      {rows.map(({ record, card, status }) => (
        <li key={record.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="min-w-0">
            <p className="font-semibold text-sm text-fg truncate">{card?.name ?? dictionary.characters.card.unnamed}</p>
            <p className="text-xs text-fg-muted">
              {[card?.classLabel, card ? formatMessage(dictionary.characters.card.level, { level: card.level }) : null, formatMessage(t.playedBy, { name: record.owner.name })]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
          <div className="flex items-center gap-3">
            {status && <span className={`text-2xs px-2 py-0.5 rounded border ${STATUS_STYLE[status]}`}>{t.status[status]}</span>}
            <a className="realm-btn realm-btn--secondary realm-btn--sm" href={campaignCharacterPath(campaignPublicId, record.publicId)}>
              <Icon name="eye" />
              {t.open}
            </a>
          </div>
        </li>
      ))}
    </ul>
  );
}

function Opener({ records, campaignId, campaignPublicId, identity, dictionary }: Omit<CampaignCharactersProps, 'lang' | 'userId'> & { identity: Identity; dictionary: TranslationDictionary }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    openRows(records, campaignId, identity)
      .then((result) => active && setRows(result))
      .catch((err) => {
        console.error('[characters] Opening the campaign characters failed:', err);
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [records, campaignId, identity]);

  if (failed) return <p className="text-xs text-fg-muted">{dictionary.characters.review.locked}</p>;
  if (!rows) return <Icon name="loader" className="animate-spin text-accent" />;
  return <List rows={rows} campaignPublicId={campaignPublicId} dictionary={dictionary} />;
}

export default function CampaignCharacters({ lang, userId, campaignId, campaignPublicId, records }: CampaignCharactersProps) {
  const dictionary = getTranslations(lang);
  const t = dictionary.characters.review;
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [locked, setLocked] = useState(false);
  const [unlocking, setUnlocking] = useState(false);

  useEffect(() => {
    if (records.length === 0) return;
    let active = true;
    loadIdentityState(userId)
      .then((state) => {
        if (!active) return;
        if (state.state === 'unlocked') setIdentity(state.identity);
        else setLocked(true);
      })
      .catch(() => active && setLocked(true));
    return () => {
      active = false;
    };
  }, [userId, records.length]);

  const opener = (unlocked: Identity) => (
    <Opener records={records} campaignId={campaignId} campaignPublicId={campaignPublicId} identity={unlocked} dictionary={dictionary} />
  );

  return (
    <section className="mb-6 p-5 rounded-2xl border border-line bg-surface space-y-3">
      <div className="space-y-1">
        <h3 className="flex items-center gap-2 font-serif font-bold text-heading">
          <Icon name="users" className="text-accent" />
          {t.heading}
        </h3>
        <p className="text-xs text-fg-muted">{records.length === 0 ? t.empty : t.text}</p>
      </div>
      {identity && opener(identity)}
      {!identity && locked && !unlocking && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-fg-muted">{t.locked}</p>
          <Button variant="secondary" size="sm" icon="lock-open" onClick={() => setUnlocking(true)}>
            {t.unlock}
          </Button>
        </div>
      )}
      {!identity && unlocking && (
        <IdentityGate userId={userId} labels={dictionary.identity} compact>
          {opener}
        </IdentityGate>
      )}
    </section>
  );
}
