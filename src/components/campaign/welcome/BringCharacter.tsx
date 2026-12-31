/**
 * "Bring a character" on the welcome page (plan section 6.11): the user's own
 * characters with what can be done with each. Characters without a campaign
 * join directly; characters of another campaign join as a copy, because a
 * character belongs to at most one campaign.
 */
import { useEffect, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import PictureRow from '../../base/PictureRow';
import IdentityGate from '../../identity/IdentityGate';
import PortraitImage from '../../character/PortraitImage';
import '../../../styles/welcome.css';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/dashboards';
import '../../../i18n/parts/identity';
import type { TranslationDictionary } from '../../../i18n/en';
import { formatMessage } from '../../../lib/ui/format';
import type { Identity } from '../../../lib/crypto/identity';
import { ensureCampaignKeys, type CampaignKeys } from '../../../lib/campaign/keys';
import { campaignPath } from '../../../lib/campaign/invites';
import { characterConformPath, characterEditPath, characterPath } from '../../../lib/characters/paths';
import { assignSections, CharacterApiError, openOwnSection } from '../../../lib/characters/client';
import { toConformRules, type CampaignCharacterRules } from '../../../lib/campaign/rules';
import { hasRuleConflicts } from '../../../lib/rules/srd521/conform';
import type { CharacterRecord, WizardCampaignLink } from '../../../lib/characters/wire';
import type { CharacterCardSection } from '../../../lib/rules/srd521/parse';

interface BringCharacterProps {
  lang: Locale;
  userId: string;
  campaign: WizardCampaignLink;
  /** The campaign's character rules: a character that differs is aligned first */
  rules: CampaignCharacterRules;
  records: CharacterRecord[];
}

type Action = 'add' | 'finish' | 'rekey';

interface Failure {
  message: string;
  retry: () => void;
}

/** Only characters without a campaign are offered (see BringCharacter) */
function actionFor(record: CharacterRecord): Action {
  if (record.rekeyRequired) return 'rekey';
  return record.status === 'complete' ? 'add' : 'finish';
}

/** Campaign keys usable for assigning, or an error that says why not yet */
async function keysFor(campaign: WizardCampaignLink, identity: Identity, dictionary: TranslationDictionary): Promise<CampaignKeys> {
  const keys = await ensureCampaignKeys(campaign.id, identity);
  if (!keys.keys.campaign) throw new CharacterApiError(409, dictionary.characters.campaign.waitingForKey);
  if (!keys.state.dmPublicKeys) throw new CharacterApiError(409, dictionary.characters.errors.campaignKeysMissing);
  return keys;
}

const withCampaign = (path: string, campaign: WizardCampaignLink) => `${path}?campaign=${campaign.publicId}`;

function Row({
  record,
  campaign,
  rules,
  identity,
  dictionary,
  busy,
  setBusy,
  onError,
}: {
  record: CharacterRecord;
  campaign: WizardCampaignLink;
  rules: CampaignCharacterRules;
  identity: Identity;
  dictionary: TranslationDictionary;
  busy: string | null;
  setBusy: (id: string | null) => void;
  onError: (failure: Failure | null) => void;
}) {
  const t = dictionary.campaignWelcome.bring;
  const [card, setCard] = useState<CharacterCardSection | null>(null);
  const action = actionFor(record);

  useEffect(() => {
    let active = true;
    void openOwnSection(record.id, 'card', record.sections.card, identity).then((opened) => {
      if (active && opened.ok) setCard(opened.value);
    });
    return () => {
      active = false;
    };
  }, [record, identity]);

  const bring = async () => {
    setBusy(record.id);
    onError(null);
    try {
      const keys = await keysFor(campaign, identity, dictionary);
      const conformRules = toConformRules(rules, true);
      const [cardSection, sheet] = await Promise.all([
        openOwnSection(record.id, 'card', record.sections.card, identity),
        openOwnSection(record.id, 'sheet', record.sections.sheet, identity),
      ]);
      if (!cardSection.ok || !sheet.ok) throw new CharacterApiError(422, 'damaged');
      // A character that differs from the campaign's rules is aligned first (plan level-up, section 6)
      if (hasRuleConflicts(sheet.value.build, conformRules)) {
        window.location.assign(characterConformPath(record.publicId, campaign.publicId));
        return;
      }
      await assignSections(record.id, { card: cardSection.handle, sheet: sheet.handle }, keys);
      window.location.assign(campaignPath(campaign.publicId));
    } catch (err) {
      console.error('[characters] Bringing a character failed:', err);
      onError({ message: err instanceof CharacterApiError && err.status !== 500 && err.status !== 422 ? err.message : t.failed, retry: () => void bring() });
      setBusy(null);
    }
  };

  const name = card?.name ?? dictionary.characters.card.unnamed;
  const known = [card?.classLabel, card ? formatMessage(dictionary.characters.card.level, { level: card.level }) : null].filter(Boolean).join(' · ');
  const detail = action === 'rekey' ? t.rekey : action === 'finish' ? t.draft : known;
  const link = (href: string, label: string) => (
    <a className="realm-btn realm-btn--ghost realm-btn--sm shrink-0" href={href} aria-label={`${label}: ${name}`}>
      {label}
    </a>
  );
  let end = link(characterPath(record.publicId), t.open);
  if (action === 'finish') end = link(withCampaign(characterEditPath(record.publicId), campaign), t.finish);
  if (action === 'add') {
    end = (
      <Button variant="ghost" size="sm" className="shrink-0" busy={busy === record.id} disabled={busy !== null} onClick={() => void bring()} aria-label={`${busy === record.id ? t.adding : t.add}: ${name}`}>
        {busy === record.id ? t.adding : t.add}
      </Button>
    );
  }
  return (
    <PictureRow
      picture={<PortraitImage portrait={card?.portrait ?? null} art={card?.art} alt="" className="realm-picture-rows__picture" />}
      name={name}
      detail={detail}
      end={end}
    />
  );
}

export default function BringCharacter({ lang, userId, campaign, rules, records }: BringCharacterProps) {
  const dictionary = getTranslations(lang);
  const t = dictionary.campaignWelcome.bring;
  const [busy, setBusy] = useState<string | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);

  // A character belongs to at most one campaign; characters of a campaign stay there
  const free = records.filter((record) => !record.campaignId);
  if (free.length === 0) return <p className="realm-welcome__note">{t.empty}</p>;

  return (
    <IdentityGate userId={userId} labels={dictionary.identity} compact>
      {(identity) => (
        <div className="space-y-3">
          <ul className="realm-surface realm-list-rule realm-picture-rows">
            {free.map((record) => (
              <Row
                key={record.id}
                record={record}
                campaign={campaign}
                rules={rules}
                identity={identity}
                dictionary={dictionary}
                busy={busy}
                setBusy={setBusy}
                onError={setFailure}
              />
            ))}
          </ul>
          <p className="text-2xs leading-snug text-fg-secondary">{t.text}</p>
          {failure && (
            <Alert
              tone="danger"
              title={t.failedTitle}
              action={
                <Button variant="ghost" size="sm" disabled={busy !== null} onClick={failure.retry}>
                  {t.retry}
                </Button>
              }
            >
              {failure.message}
            </Alert>
          )}
        </div>
      )}
    </IdentityGate>
  );
}
