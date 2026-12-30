/** The file input of an own portrait and what to do with an uploaded one: crop, remove (PortraitChoice.tsx) */
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import { later } from '../../base/Later';
import { formatMessage } from '../../../lib/ui/format';
import { usePortraitUrl } from '../usePortraitUrl';
import type { CharacterDraft, StepProps } from './types';
import type { usePortraitUpload } from './usePortraitUpload';
import '../../../i18n/parts/imageUpload';
import '../../../i18n/parts/characters';

const ImageCropEditor = later(() => import('../../base/ImageCropEditor'), { spinner: true });

type PortraitUpload = ReturnType<typeof usePortraitUpload>;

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
          alt={formatMessage(dictionary.characters.card.portraitAlt, { name: data.name })}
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
