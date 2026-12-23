/**
 * Alignment and details (name, encrypted portrait, profile with physical
 * characteristics, lifestyle and faith, story, notes).
 */
import Alert from '../../base/Alert';
import Artwork from '../../base/Artwork';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import ImageCropEditor from '../../base/ImageCropEditor';
import OptionCard from '../../base/OptionCard';
import SelectField from '../../base/SelectField';
import TextField from '../../base/TextField';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import { formatMessage } from '../../../lib/ui/format';
import { usePortraitUrl } from '../usePortraitUrl';
import { ALIGNMENTS } from '../../../lib/rules/srd521/types';
import { LIFESTYLES, LIMITS, PROFILE_FIELDS, STORY_FIELDS, type CharacterProfile, type Lifestyle, type PortraitRef } from '../../../lib/rules/srd521/parse';
import { cropStyle } from '../../../lib/images/crop';
import { portraitArt } from '../../../lib/art';
import type { CharacterDraft, StepProps } from './types';
import { usePortraitUpload } from './usePortraitUpload';
import '../../../styles/sheet.css';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';

type PortraitUpload = ReturnType<typeof usePortraitUpload>;

export function StepAlignment({ data, update, dictionary, t }: StepProps) {
  const names = dictionary.rules.alignments;
  return (
    <div className="space-y-6">
      <WizardStepHeader title={t.alignmentStep.title} description={t.alignmentStep.text} />
      <div role="radiogroup" aria-label={t.alignmentStep.title} className="grid gap-2 sm:grid-cols-3">
        {ALIGNMENTS.map((alignment) => (
          <OptionCard
            key={alignment}
            title={names[alignment]}
            checked={data.build.alignment === alignment}
            onSelect={() => update({ build: { ...data.build, alignment } })}
          />
        ))}
        <OptionCard
          title={names.none}
          checked={data.build.alignment === null}
          onSelect={() => update({ build: { ...data.build, alignment: null } })}
        />
      </div>
    </div>
  );
}

/**
 * Shows a decrypted portrait in its chosen square (phase F8); without an own
 * portrait the card's painted species portrait (`art`, plan 20261220 phase 8)
 */
export function PortraitImage({ portrait, art, alt, className, tall = false }: { portrait: PortraitRef | null; art?: string | null; alt: string; className?: string; tall?: boolean }) {
  const url = usePortraitUrl(portrait);
  const painted = portrait ? null : portraitArt(art);
  // The upright portrait (paper doll) uses its own crop when set
  const crop = tall ? (portrait?.cropTall ?? null) : portrait?.crop;
  let picture = <Icon name="emblem-character" size={40} className="text-fg-faint" />;
  if (url) picture = <img src={url} alt={alt} className="w-full h-full object-cover" style={cropStyle(crop)} />;
  else if (painted) picture = <Artwork id={painted} alt={alt} sizes={tall ? '16rem' : '6rem'} className="w-full h-full" />;
  return (
    <span className={`flex items-center justify-center overflow-hidden rounded-xl border border-line bg-surface-sunken ${className ?? 'w-24 h-24'}`}>
      {picture}
    </span>
  );
}

/** The hidden file input of the own portrait (the visible controls open it) */
export function PortraitFileInput({ upload }: { upload: PortraitUpload }) {
  return (
    <input
      ref={upload.inputRef}
      type="file"
      accept="image/png,image/jpeg,image/webp"
      className="sr-only"
      tabIndex={-1}
      aria-hidden="true"
      onChange={(event) => void upload.replace(event.target.files?.[0])}
    />
  );
}

/** Crop, remove and the crop editor of an uploaded portrait, with the upload's error */
export function PortraitTools({ data, update, upload, dictionary, t }: { data: CharacterDraft; update: StepProps['update']; upload: PortraitUpload; dictionary: StepProps['dictionary']; t: StepProps['t']['detailsStep'] }) {
  const cropUrl = usePortraitUrl(upload.cropping ? data.portrait : null);
  return (
    <>
      {data.portrait && !upload.uploading && (
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" icon={upload.cropping ? 'check' : 'image'} onClick={() => upload.setCropping((open) => !open)} aria-expanded={upload.cropping}>
            {upload.cropping ? dictionary.imageUpload.doneCrop : dictionary.imageUpload.adjustCrop}
          </Button>
          <Button variant="ghost" size="sm" icon="trash" onClick={() => upload.remove()}>
            {t.portraitRemove}
          </Button>
        </div>
      )}
      {upload.cropping && data.portrait && cropUrl && (
        <ImageCropEditor
          src={cropUrl}
          alt={formatMessage(t.portraitAlt, { name: data.name })}
          uses={['avatar', 'portrait'] as const}
          value={{ ...(data.portrait.crop ? { avatar: data.portrait.crop } : {}), ...(data.portrait.cropTall ? { portrait: data.portrait.cropTall } : {}) }}
          onChange={(crops) => {
            if (!data.portrait) return;
            const { crop: _previous, cropTall: _previousTall, ...rest } = data.portrait;
            update({ portrait: { ...rest, ...(crops.avatar ? { crop: crops.avatar } : {}), ...(crops.portrait ? { cropTall: crops.portrait } : {}) } });
          }}
          labels={dictionary.imageUpload}
        />
      )}
      {upload.error && <Alert tone="danger">{upload.error}</Alert>}
    </>
  );
}

export function StepDetails({ data, update, dictionary, t: tw }: StepProps) {
  const t = tw.detailsStep;
  const upload = usePortraitUpload(data, update, t);

  const profile: CharacterProfile = data.profile ?? {};
  const setProfile = (patch: Partial<CharacterProfile>) => update({ profile: { ...profile, ...patch } });
  const lifestyleOptions: { value: Lifestyle | ''; label: string }[] = [
    { value: '', label: t.lifestyleNone },
    ...LIFESTYLES.map((value) => ({ value, label: dictionary.rules.lifestyles[value] })),
  ];

  return (
    <div className="space-y-6">
      <WizardStepHeader title={t.title} description={t.text} />

      <TextField
        label={t.name}
        value={data.name}
        onChange={(name) => update({ name })}
        placeholder={t.namePlaceholder}
        maxLength={LIMITS.name}
        required
      />

      <div className="space-y-2">
        <span className="block text-xs font-semibold text-fg-secondary">{t.portrait}</span>
        <div className="flex flex-wrap items-center gap-4">
          {/* The portrait itself opens the file dialog, like the button (feedback 3.2). */}
          <button type="button" className="realm-portrait-picker" onClick={upload.open} disabled={upload.uploading} aria-label={t.portraitChoose}>
            <PortraitImage portrait={data.portrait} art={data.art} alt={formatMessage(t.portraitAlt, { name: data.name })} />
            <span className="realm-portrait-picker__overlay" aria-hidden="true">
              <Icon name={upload.uploading ? 'loader' : 'image'} className={upload.uploading ? 'animate-spin' : undefined} />
              <span>{upload.uploading ? t.portraitUploading : t.portraitChoose}</span>
            </span>
          </button>
          <div className="space-y-2">
            <PortraitFileInput upload={upload} />
            <Button variant="secondary" size="sm" icon="image" busy={upload.uploading} onClick={upload.open}>
              {upload.uploading ? t.portraitUploading : t.portraitChoose}
            </Button>
            <p className="text-2xs text-fg-muted max-w-sm">{t.portraitHint}</p>
          </div>
        </div>
        <PortraitTools data={data} update={update} upload={upload} dictionary={dictionary} t={t} />
      </div>

      <div className="space-y-4 pt-4 border-t border-line-subtle">
        <div>
          <h3 className="font-serif font-bold text-heading">{t.profileTitle}</h3>
          <p className="text-2xs text-fg-muted mt-1">{t.profileHint}</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {PROFILE_FIELDS.filter((field) => field !== 'faith').map((field) => (
            <TextField
              key={field}
              label={t.profile[field]}
              value={profile[field] ?? ''}
              onChange={(value) => setProfile({ [field]: value })}
              maxLength={LIMITS.profileField}
            />
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label={t.profile.lifestyle}
            value={profile.lifestyle ?? ''}
            options={lifestyleOptions}
            onChange={(value) => setProfile({ lifestyle: value === '' ? undefined : value })}
            hint={t.lifestyleHint}
          />
          <TextField label={t.profile.faith} value={profile.faith ?? ''} onChange={(faith) => setProfile({ faith })} maxLength={LIMITS.profileField} hint={t.faithHint} />
        </div>
      </div>

      <div className="space-y-4 pt-4 border-t border-line-subtle">
        <div>
          <h3 className="font-serif font-bold text-heading">{t.storyTitle}</h3>
          <p className="text-2xs text-fg-muted mt-1">{t.storyHint}</p>
        </div>
        {STORY_FIELDS.map((field) => (
          <TextField
            key={field}
            label={t.fields[field]}
            value={data.story[field]}
            onChange={(value) => update({ story: { ...data.story, [field]: value } })}
            rows={field === 'backstory' ? 6 : 3}
            maxLength={LIMITS.storyField}
          />
        ))}
        <TextField label={t.notes} value={data.notes} onChange={(notes) => update({ notes })} rows={4} maxLength={LIMITS.notes} />
      </div>
    </div>
  );
}
