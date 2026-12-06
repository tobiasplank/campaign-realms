/**
 * "Bring a character" on the welcome page (plan section 6.11): the user's own
 * characters with what can be done with each. Characters without a campaign
 * join directly; characters of another campaign join as a copy, because a
 * character belongs to at most one campaign.
 */
import { useEffect, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import IdentityGate from '../../identity/IdentityGate';
import { PortraitImage } from '../../character/wizard/StepDetails';
import { getTranslations, type Locale } from '../../../i18n';
import type { TranslationDictionary } from '../../../i18n/en';
import { formatMessage } from '../../../lib/ui/format';
import type { Identity } from '../../../lib/crypto/identity';
import { ensureCampaignKeys, type CampaignKeys } from '../../../lib/campaign/keys';
import { campaignPath } from '../../../lib/campaign/invites';
import { characterConformPath, characterEditPath, characterPath } from '../../../lib/characters/paths';
import { assignSections, CharacterApiError, duplicateCharacter, openOwnSection, reduceSheet } from '../../../lib/characters/client';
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

type Action = 'add' | 'copy' | 'here' | 'finish' | 'rekey';

function actionFor(record: CharacterRecord, campaignId: string): Action {
  if (record.rekeyRequired) return 'rekey';
  if (record.campaignId === campaignId) return 'here';
  if (record.campaignId) return 'copy';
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
  onError: (message: string) => void;
}) {
  const t = dictionary.campaignWelcome.bring;
  const [card, setCard] = useState<CharacterCardSection | null>(null);
  const action = actionFor(record, campaign.id);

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
    try {
      const keys = await keysFor(campaign, identity, dictionary);
      const conformRules = toConformRules(rules, true);
      if (action === 'add') {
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
      } else {
        const copy = await duplicateCharacter(record, identity, (value) => formatMessage(dictionary.characters.card.copyName, { name: value }));
        const { card: cardHandle, sheet } = copy.handles;
        // A copied draft continues in the wizard and joins when it is complete.
        if (record.status !== 'complete' || !cardHandle || !sheet) {
          window.location.assign(withCampaign(characterEditPath(copy.publicId), campaign));
          return;
        }
        const original = await openOwnSection(record.id, 'sheet', record.sections.sheet, identity);
        if (original.ok && hasRuleConflicts(reduceSheet(original.value).sheet.build, conformRules)) {
          window.location.assign(characterConformPath(copy.publicId, campaign.publicId));
          return;
        }
        await assignSections(copy.id, { card: cardHandle, sheet }, keys);
      }
      window.location.assign(campaignPath(campaign.publicId));
    } catch (err) {
      console.error('[characters] Bringing a character failed:', err);
      onError(err instanceof CharacterApiError && err.status !== 500 && err.status !== 422 ? err.message : t.failed);
      setBusy(null);
    }
  };

  const name = card?.name ?? dictionary.characters.card.unnamed;
  return (
    <li className="flex flex-wrap items-center gap-3 py-3">
      <PortraitImage portrait={card?.portrait ?? null} alt={formatMessage(dictionary.characterWizard.detailsStep.portraitAlt, { name })} className="w-10 h-10 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-sm text-fg truncate">{name}</p>
        <p className="text-xs text-fg-muted truncate">
          {[card?.classLabel, card ? formatMessage(dictionary.characters.card.level, { level: card.level }) : null, record.status !== 'complete' ? t.draft : null]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>
      {action === 'here' && <span className="text-2xs text-fg-muted">{t.here}</span>}
      {action === 'rekey' && (
        <a className="realm-btn realm-btn--ghost realm-btn--sm" href={characterPath(record.publicId)}>
          {t.rekey}
        </a>
      )}
      {action === 'finish' && (
        <a className="realm-btn realm-btn--secondary realm-btn--sm" href={withCampaign(characterEditPath(record.publicId), campaign)}>
          <Icon name="pencil" />
          {t.finish}
        </a>
      )}
      {(action === 'add' || action === 'copy') && (
        <Button
          variant={action === 'add' ? 'primary' : 'secondary'}
          size="sm"
          icon={action === 'add' ? 'plus' : 'files'}
          busy={busy === record.id}
          disabled={busy !== null}
          onClick={() => void bring()}
        >
          {busy === record.id ? t.adding : action === 'add' ? t.add : t.copy}
        </Button>
      )}
    </li>
  );
}

export default function BringCharacter({ lang, userId, campaign, rules, records }: BringCharacterProps) {
  const dictionary = getTranslations(lang);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (records.length === 0) return <p className="text-xs text-fg-muted">{dictionary.campaignWelcome.bring.empty}</p>;

  return (
    <IdentityGate userId={userId} labels={dictionary.identity} compact>
      {(identity) => (
        <div className="space-y-3">
          <ul className="divide-y divide-line-subtle">
            {records.map((record) => (
              <Row
                key={record.id}
                record={record}
                campaign={campaign}
                rules={rules}
                identity={identity}
                dictionary={dictionary}
                busy={busy}
                setBusy={setBusy}
                onError={setError}
              />
            ))}
          </ul>
          {error && <Alert tone="danger">{error}</Alert>}
        </div>
      )}
    </IdentityGate>
  );
}
