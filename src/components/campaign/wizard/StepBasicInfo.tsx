/**
 * Campaign wizard step: title, description, languages and cover image.
 */
import Artwork from '../../base/Artwork';
import Icon from '../../base/Icon';
import { BANNER_PRESETS, artUrl, bannerPresetOf } from '../../../lib/art';
import { CAMPAIGN_IMAGE_USES } from '../../../lib/images/crop';
import TextField from '../../base/TextField';
import ImageUploadField from '../../base/ImageUploadField';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import { CAMPAIGN_THUMBNAIL_PRESET, PREVIEW_THUMBNAIL_PRESET } from '../../../lib/images/compressor';
import {
  CAMPAIGN_DESCRIPTION_MAX,
  CAMPAIGN_LANGUAGES,
  CAMPAIGN_TITLE_MAX,
  CAMPAIGN_TITLE_MIN,
} from '../../../lib/campaign/wizard';
import type { CampaignStepProps } from './types';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../styles/campaign.css';

interface StepBasicInfoProps extends CampaignStepProps {
  imageLabels: TranslationDictionary['imageUpload'];
  /** Settings mode: new covers are charged to this campaign right away */
  campaignId?: string;
}

const LANGUAGE_LABEL_KEYS = {
  de: 'languagesDe',
  en: 'languagesEn',
  fr: 'languagesFr',
  es: 'languagesEs',
  it: 'languagesIt',
} as const;

export default function StepBasicInfo({ data, update, t, imageLabels, campaignId }: StepBasicInfoProps) {
  const titleLength = data.title.trim().length;
  const titleError =
    data.title.length > 0 && titleLength < CAMPAIGN_TITLE_MIN
      ? t.validation.titleMinLength
      : titleLength > CAMPAIGN_TITLE_MAX
        ? t.validation.titleMaxLength
        : null;

  const preset = bannerPresetOf(data.thumbnail.url);

  const toggleLanguage = (code: string) => {
    if (data.languages.includes(code)) {
      // Keep at least one language.
      if (data.languages.length > 1) update({ languages: data.languages.filter((lang) => lang !== code) });
    } else {
      update({ languages: [...data.languages, code] });
    }
  };

  return (
    <div className="space-y-6">
      <WizardStepHeader title={t.steps.basicInfo} />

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

      <fieldset className="space-y-2.5">
        <legend className="text-sm font-medium text-fg">{t.fields.languages}</legend>
        <p className="text-xs text-fg-muted">{t.fields.languagesHint}</p>
        <div className="flex flex-wrap gap-2">
          {CAMPAIGN_LANGUAGES.map((code) => {
            const selected = data.languages.includes(code);
            return (
              <button
                key={code}
                type="button"
                className="realm-chip"
                aria-pressed={selected ? 'true' : 'false'}
                onClick={() => toggleLanguage(code)}
              >
                <Icon name={selected ? 'check' : 'plus'} />
                <span>{t.fields[LANGUAGE_LABEL_KEYS[code]]}</span>
              </button>
            );
          })}
        </div>
      </fieldset>

      {/* Only painted banners are offered; the section waits until there is one */}
      {BANNER_PRESETS.length > 0 && (
      <fieldset className="space-y-2.5">
        <legend className="text-sm font-medium text-fg">{t.fields.bannerPresets}</legend>
        <p className="text-xs text-fg-muted">{t.fields.bannerPresetsHint}</p>
        <div className="realm-banner-presets">
          {BANNER_PRESETS.map((id) => (
            <button
              key={id}
              type="button"
              className="realm-banner-preset"
              aria-pressed={preset === id ? 'true' : 'false'}
              onClick={() => update({ thumbnail: { url: artUrl(id), stats: null, crops: {} } })}
            >
              <Artwork id={id} sizes="12rem" />
              <span>{t.fields.bannerPresetNames[id]}</span>
            </button>
          ))}
        </div>
      </fieldset>
      )}

      <ImageUploadField
        label={t.fields.thumbnail}
        help={t.fields.thumbnailHelp}
        value={data.thumbnail}
        onChange={(thumbnail) => update({ thumbnail })}
        uploadUrl={campaignId ? `/api/campaigns/upload-thumbnail?campaign=${campaignId}` : '/api/campaigns/upload-thumbnail'}
        preset={CAMPAIGN_THUMBNAIL_PRESET}
        previewPreset={PREVIEW_THUMBNAIL_PRESET}
        labels={imageLabels}
        cropUses={CAMPAIGN_IMAGE_USES}
      />
    </div>
  );
}
