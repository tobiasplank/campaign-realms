/**
 * Alignment and details (name, encrypted portrait, profile with physical
 * characteristics, lifestyle and faith, story, notes).
 */
import { useEffect, useRef, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import ImageCropEditor from '../../base/ImageCropEditor';
import OptionCard from '../../base/OptionCard';
import SelectField from '../../base/SelectField';
import TextField from '../../base/TextField';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import { formatMessage } from '../../../lib/ui/format';
import { CHARACTER_AVATAR_PRESET, compressImageToWebP } from '../../../lib/images/compressor';
import { deletePortrait, loadPortraitUrl, uploadPortrait, CharacterApiError } from '../../../lib/characters/client';
import { ALIGNMENTS } from '../../../lib/rules/srd521/types';
import { LIFESTYLES, LIMITS, PROFILE_FIELDS, STORY_FIELDS, type CharacterProfile, type Lifestyle, type PortraitRef } from '../../../lib/rules/srd521/parse';
import { cropStyle } from '../../../lib/images/crop';
import type { StepProps } from './types';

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

/** Object URL of a decrypted portrait, released on change; a new crop does not reload it */
function usePortraitUrl(portrait: PortraitRef | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    let created: string | null = null;
    setUrl(null);
    if (portrait) {
      void loadPortraitUrl(portrait).then((result) => {
        created = result;
        if (active) setUrl(result);
        else if (result) URL.revokeObjectURL(result);
      });
    }
    return () => {
      active = false;
      if (created) URL.revokeObjectURL(created);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only when the stored portrait changes, not with every new object
  }, [portrait?.path, portrait?.key]);
  return url;
}

/** Shows a decrypted portrait in its chosen square (phase F8) */
export function PortraitImage({ portrait, alt, className, tall = false }: { portrait: PortraitRef | null; alt: string; className?: string; tall?: boolean }) {
  const url = usePortraitUrl(portrait);
  // The upright portrait (paper doll) uses its own crop when set
  const crop = tall ? (portrait?.cropTall ?? null) : portrait?.crop;
  return (
    <span className={`flex items-center justify-center overflow-hidden rounded-xl border border-line bg-surface-sunken ${className ?? 'w-24 h-24'}`}>
      {url ? <img src={url} alt={alt} className="w-full h-full object-cover" style={cropStyle(crop)} /> : <Icon name="emblem-character" size={40} className="text-fg-faint" />}
    </span>
  );
}

export function StepDetails({ data, update, dictionary, t: tw }: StepProps) {
  const t = tw.detailsStep;
  const [cropping, setCropping] = useState(false);
  const cropUrl = usePortraitUrl(cropping ? data.portrait : null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const replacePortrait = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const compressed = await compressImageToWebP(file, CHARACTER_AVATAR_PRESET);
      const portrait = await uploadPortrait(compressed.blob);
      setCropping(false);
      const previous = data.portrait;
      update({ portrait });
      if (previous) void deletePortrait(previous.path);
    } catch (err) {
      setError(err instanceof CharacterApiError && err.status !== 500 ? err.message : t.portraitFailed);
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const removePortrait = () => {
    if (data.portrait) void deletePortrait(data.portrait.path);
    setCropping(false);
    update({ portrait: null });
  };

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
          <button
            type="button"
            className="realm-portrait-picker"
            onClick={() => inputRef.current?.click()}
            disabled={uploading}
            aria-label={t.portraitChoose}
          >
            <PortraitImage portrait={data.portrait} alt={formatMessage(t.portraitAlt, { name: data.name })} />
            <span className="realm-portrait-picker__overlay" aria-hidden="true">
              <Icon name={uploading ? 'loader' : 'image'} className={uploading ? 'animate-spin' : undefined} />
              <span>{uploading ? t.portraitUploading : t.portraitChoose}</span>
            </span>
          </button>
          <div className="space-y-2">
            <input
              ref={inputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              onChange={(event) => void replacePortrait(event.target.files?.[0])}
            />
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" icon="image" busy={uploading} onClick={() => inputRef.current?.click()}>
                {uploading ? t.portraitUploading : t.portraitChoose}
              </Button>
              {data.portrait && !uploading && (
                <Button variant="secondary" size="sm" icon={cropping ? 'check' : 'image'} onClick={() => setCropping((open) => !open)} aria-expanded={cropping}>
                  {cropping ? dictionary.imageUpload.doneCrop : dictionary.imageUpload.adjustCrop}
                </Button>
              )}
              {data.portrait && !uploading && (
                <Button variant="ghost" size="sm" icon="trash" onClick={removePortrait}>
                  {t.portraitRemove}
                </Button>
              )}
            </div>
            <p className="text-2xs text-fg-muted max-w-sm">{t.portraitHint}</p>
          </div>
        </div>
        {cropping && data.portrait && cropUrl && (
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
        {error && <Alert tone="danger">{error}</Alert>}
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
