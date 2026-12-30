/**
 * The optional picture of an adventuring party in its form (plan
 * 20261221_plan_next_stage/04, FB-18). A chosen file stays in this browser
 * until the form is saved (`uploadPartyPicture`), so leaving the form leaves
 * no file behind.
 */
import { useEffect, useRef, useState } from 'react';
import { later } from '../../base/Later';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import { useWikiImage } from '../../codex/useWikiImage';
import type { TranslationDictionary } from '../../../i18n/en';
import type { PictureDraft } from '../../../lib/campaign/partySaving';
import '../../../i18n/parts/imageUpload';

// Loaded when they are shown (fix plan S8)
const ImageCropEditor = later(() => import('../../base/ImageCropEditor'), { spinner: true });

export default function PartyPictureField({ value, onChange, disabled, dictionary }: { value: PictureDraft; onChange: (value: PictureDraft) => void; disabled: boolean; dictionary: Pick<TranslationDictionary, 'parties' | 'imageUpload'> }) {
  const t = dictionary.parties;
  const input = useRef<HTMLInputElement>(null);
  const [invalid, setInvalid] = useState(false);
  const storedUrl = useWikiImage(value.file ? null : value.stored);
  const [fileUrl, setFileUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!value.file) {
      setFileUrl(null);
      return;
    }
    const url = URL.createObjectURL(value.file);
    setFileUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [value.file]);

  const choose = async (file: File | undefined) => {
    if (input.current) input.current.value = '';
    if (!file) return;
    // Loaded with the first chosen file: this form is part of every campaign page
    const { isImageFile } = await import('../../../lib/images/compressor');
    // A file that names itself a picture may still be broken
    const readable = isImageFile(file) && (await createImageBitmap(file).then((bitmap) => (bitmap.close(), true)).catch(() => false));
    setInvalid(!readable);
    if (readable) onChange({ stored: null, file, crop: null });
  };

  const url = value.file ? fileUrl : value.stored ? storedUrl : null;
  const has = value.file !== null || value.stored !== null;
  return (
    <div className="space-y-2">
      <div>
        <span className="block text-sm font-medium text-fg">{t.picture}</span>
        <p className="text-2xs text-fg-muted">{t.pictureHint}</p>
      </div>
      {url && (
        <ImageCropEditor key={url} src={url} alt={dictionary.imageUpload.previewAlt} uses={['party']} value={value.crop ? { party: value.crop } : {}} onChange={(crops) => onChange({ ...value, crop: crops.party ?? null })} labels={dictionary.imageUpload} />
      )}
      <div className="flex flex-wrap gap-2">
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" tabIndex={-1} aria-hidden="true" onChange={(event) => void choose(event.target.files?.[0])} />
        <Button variant="secondary" size="sm" icon="image" disabled={disabled} onClick={() => input.current?.click()}>
          {has ? t.pictureReplace : t.pictureAdd}
        </Button>
        {has && (
          <Button variant="ghost" size="sm" icon="trash" disabled={disabled} onClick={() => onChange({ stored: null, file: null, crop: null })}>
            {t.pictureRemove}
          </Button>
        )}
      </div>
      {invalid && <Alert tone="danger">{t.pictureInvalid}</Alert>}
    </div>
  );
}
