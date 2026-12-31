/**
 * Title, description, picture and languages of a campaign, for creating it
 * and for its settings.
 */
import Checkbox from '../../base/Checkbox';
import TextField from '../../base/TextField';
import type { TranslationDictionary } from '../../../i18n/en';
import type { BannerPreset } from '../../../lib/art';
import { CAMPAIGN_DESCRIPTION_MAX, CAMPAIGN_LANGUAGES, CAMPAIGN_TITLE_MAX, CAMPAIGN_TITLE_MIN } from '../../../lib/campaign/wizard';
import CampaignPicture from './CampaignPicture';
import type { CampaignFormProps, CampaignWizardText } from './types';
import '../../../styles/campaign-setup.css';

interface BasicFieldsProps extends CampaignFormProps {
  labels: TranslationDictionary['imageUpload'];
  closeLabel: string;
  /** Settings: the picture stands large beside the fields and is charged to this campaign */
  campaignId?: string;
  /** The painted banner the campaign shows without a chosen picture (settings) */
  given?: BannerPreset | null;
}

const LANGUAGE_LABEL_KEYS = {
  de: 'languagesDe',
  en: 'languagesEn',
  fr: 'languagesFr',
  es: 'languagesEs',
  it: 'languagesIt',
} as const;

/** The campaign's languages in the reader's words */
export const languageNames = (languages: readonly string[], t: CampaignWizardText): string =>
  CAMPAIGN_LANGUAGES.filter((code) => languages.includes(code)).map((code) => t.fields[LANGUAGE_LABEL_KEYS[code]]).join(', ');

export default function BasicFields({ data, update, t, labels, closeLabel, campaignId, given }: BasicFieldsProps) {
  const titleLength = data.title.trim().length;
  const titleError =
    data.title.length > 0 && titleLength < CAMPAIGN_TITLE_MIN
      ? t.validation.titleMinLength
      : titleLength > CAMPAIGN_TITLE_MAX
        ? t.validation.titleMaxLength
        : null;

  const toggleLanguage = (code: string, on: boolean) => {
    const next = CAMPAIGN_LANGUAGES.filter((entry) => (entry === code ? on : data.languages.includes(entry)));
    // Keep at least one language.
    if (next.length > 0) update({ languages: next });
  };

  const picture = (
    <CampaignPicture value={data.thumbnail} onChange={(thumbnail) => update({ thumbnail })} t={t} labels={labels} closeLabel={closeLabel} campaignId={campaignId} given={given} title={data.title.trim()} large={campaignId !== undefined} />
  );

  return (
    <div className={campaignId === undefined ? 'space-y-5' : 'realm-setup-general'}>
      {campaignId !== undefined && <div className="realm-setup-general__picture">{picture}</div>}
      <div className="space-y-5">
        <TextField
          label={t.fields.title}
          value={data.title}
          onChange={(title) => update({ title })}
          placeholder={t.fields.titlePlaceholder}
          maxLength={CAMPAIGN_TITLE_MAX}
          showCounter
          required
          error={titleError}
        />
        <TextField
          label={t.fields.description}
          value={data.description}
          onChange={(description) => update({ description })}
          placeholder={t.fields.descriptionPlaceholder}
          rows={3}
          maxLength={CAMPAIGN_DESCRIPTION_MAX}
          showCounter
        />
        {campaignId === undefined && picture}
        <fieldset className="space-y-2">
          <legend className="realm-field-label">{t.fields.languages}</legend>
          <div className="realm-surface realm-setup-languages">
            {CAMPAIGN_LANGUAGES.map((code) => (
              <Checkbox key={code} checked={data.languages.includes(code)} onChange={(on) => toggleLanguage(code, on)} label={t.fields[LANGUAGE_LABEL_KEYS[code]]} />
            ))}
          </div>
          <p className="realm-setup-note">{t.fields.languagesHint}</p>
        </fieldset>
      </div>
    </div>
  );
}
