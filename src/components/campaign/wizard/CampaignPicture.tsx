/**
 * The campaign's picture (redesign, stage 10): one of the painted ones or an
 * own one, which is compressed to WebP in the browser (full size plus a small
 * preview) and uploaded. The visible part per use is chosen without changing
 * the file (phase F8); an own picture asks for it at once.
 */
import { useRef, useState, type DragEvent } from 'react';
import { later } from '../../base/Later';
import Alert from '../../base/Alert';
import Artwork from '../../base/Artwork';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import Icon from '../../base/Icon';
import type { TranslationDictionary } from '../../../i18n/en';
import { readAnswer } from '../../../lib/api/client';
import { apiFetch } from '../../../lib/api/request';
import { BANNER_PRESETS, artUrl, bannerPresetOf, type BannerPreset } from '../../../lib/art';
import { CAMPAIGN_THUMBNAIL_PRESET, PREVIEW_THUMBNAIL_PRESET, compressWithDualVariants, isImageFile } from '../../../lib/images/compressor';
import { parseCampaignCrops } from '../../../lib/images/campaignCrops';
import { cropFrameStyle } from '../../../lib/images/crop';
import type { CampaignPictureValue, CampaignWizardText } from './types';
import '../../../styles/campaign-setup.css';

// Loaded when it is shown (fix plan S8)
const CampaignCropEditor = later(() => import('./CampaignCropEditor'), { spinner: true });

interface CampaignPictureProps {
  value: CampaignPictureValue;
  onChange: (value: CampaignPictureValue) => void;
  t: CampaignWizardText;
  labels: TranslationDictionary['imageUpload'];
  closeLabel: string;
  /** Settings: new pictures are charged to this campaign right away */
  campaignId?: string;
  /** Shows the picture large, the choice opens in a dialog (settings) */
  large?: boolean;
  /** The painted banner the campaign shows without a chosen picture (settings) */
  given?: BannerPreset | null;
  /** The campaign's name, for the preview of its head */
  title: string;
}

export default function CampaignPicture({ value, onChange, t, labels, closeLabel, campaignId, large = false, given = null, title }: CampaignPictureProps) {
  const f = t.fields;
  const fileInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  /** The parts being cut; they count once they are applied */
  const [crops, setCrops] = useState<CampaignPictureValue['crops'] | null>(null);
  const preset = bannerPresetOf(value.url);
  const own = Boolean(value.url) && !preset;
  const painted = value.url ? preset : given;

  const upload = async (file: File) => {
    if (busy) return;
    if (!isImageFile(file)) {
      setError(labels.invalidImage);
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const result = await compressWithDualVariants(file, CAMPAIGN_THUMBNAIL_PRESET, PREVIEW_THUMBNAIL_PRESET);
      URL.revokeObjectURL(result.full.previewUrl);
      URL.revokeObjectURL(result.thumbnail.previewUrl);
      const form = new FormData();
      form.append('file', result.full.file);
      form.append('thumb', result.thumbnail.file);
      const response = await apiFetch(campaignId ? `/api/campaigns/upload-thumbnail?campaign=${campaignId}` : '/api/campaigns/upload-thumbnail', { method: 'POST', body: form });
      const answer = await readAnswer(response);
      const url = answer.text('url');
      if (!response.ok || !answer.flag('success') || !url) {
        // Quota and rate limits come with a translated message from the server.
        const limitHit = response.status === 413 || response.status === 429;
        setError((limitHit && answer.text('error')) || labels.uploadFailed);
        return;
      }
      setChoosing(false);
      onChange({ url, crops: {} });
      setCrops({});
    } catch (err) {
      console.error('[campaign] Compressing or uploading the picture failed:', err);
      setError(labels.compressionFailed);
    } finally {
      setBusy(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const drop = {
    'data-dragging': dragging || undefined,
    onDragOver: (event: DragEvent) => {
      event.preventDefault();
      setDragging(true);
    },
    onDragLeave: () => setDragging(false),
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      setDragging(false);
      const file = event.dataTransfer.files?.[0];
      if (file) void upload(file);
    },
  };

  const pickFile = () => fileInput.current?.click();
  const cropButton = value.url && (
    <Button variant="ghost" size="sm" icon="pencil" onClick={() => setCrops(value.crops ?? {})}>
      {f.crop}
    </Button>
  );
  const removeButton = value.url && (
    <Button variant="ghost" size="sm" icon="rotate-ccw" onClick={() => onChange({ url: '', crops: {} })}>
      {f.removeImage}
    </Button>
  );

  const choice = (
    <div className="realm-setup-pictures" role="group" aria-label={f.thumbnail} {...drop}>
      {BANNER_PRESETS.map((id) => (
        <button
          key={id}
          type="button"
          className="realm-setup-picture"
          aria-pressed={preset === id}
          onClick={() => {
            setError(null);
            onChange({ url: artUrl(id), crops: {} });
            setChoosing(false);
          }}
        >
          <Artwork id={id} sizes="10rem" />
          <span className={preset === id ? 'realm-chosen' : undefined}>{f.bannerPresetNames[id]}</span>
        </button>
      ))}
      {own && (
        <button type="button" className="realm-setup-picture" aria-pressed="true" onClick={() => setCrops(value.crops ?? {})}>
          <span className="realm-art">
            <img src={value.url} alt="" style={cropFrameStyle(value.crops?.card)} />
          </span>
          <span className="realm-chosen">{f.ownImage}</span>
        </button>
      )}
      <button type="button" className="realm-setup-picture realm-setup-picture--own" disabled={busy} aria-busy={busy || undefined} onClick={pickFile}>
        <Icon name={busy ? 'loader' : 'image'} className={busy ? 'animate-spin' : undefined} />
        <span>{busy ? f.uploading : own ? f.otherImage : f.ownImage}</span>
      </button>
    </div>
  );

  return (
    <div className="space-y-2">
      {!large && <p className="realm-field-label">{f.thumbnail}</p>}
      <input
        ref={fileInput}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        tabIndex={-1}
        aria-label={f.ownImage}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void upload(file);
        }}
      />
      {large ? (
        <>
          {(own || painted) && (
            <div className="realm-setup-cover" {...drop}>
              {painted ? <Artwork id={painted} sizes="(min-width: 64rem) 26rem, 100vw" /> : <img src={value.url} alt="" style={cropFrameStyle(value.crops?.card)} />}
            </div>
          )}
          {!own && !painted && <p className="realm-setup-note">{f.noImage}</p>}
          <div className="flex flex-wrap justify-center gap-x-6 gap-y-1">
            <Button variant="ghost" size="sm" icon="image" busy={busy} onClick={() => setChoosing(true)}>
              {f.otherImage}
            </Button>
            {cropButton}
          </div>
        </>
      ) : (
        <>
          {choice}
          {value.url ? (
            <div className="flex flex-wrap gap-x-6 gap-y-1">
              {cropButton}
              {removeButton}
            </div>
          ) : (
            <p className="realm-setup-note">{f.noImage}</p>
          )}
        </>
      )}
      {error && !choosing && <Alert tone="danger">{error}</Alert>}

      {choosing && (
        <Dialog open title={f.thumbnail} closeLabel={closeLabel} onClose={() => setChoosing(false)} size="lg">
          <div className="space-y-3">
            {choice}
            {removeButton}
            {error && <Alert tone="danger">{error}</Alert>}
          </div>
        </Dialog>
      )}
      {crops && value.url && (
        <Dialog
          open
          title={own ? f.ownImage : f.crop}
          closeLabel={closeLabel}
          onClose={() => setCrops(null)}
          size="lg"
          footer={
            <>
              <Button variant="ghost" busy={busy} onClick={pickFile}>
                {f.otherImage}
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  onChange({ ...value, crops: parseCampaignCrops(crops) });
                  setCrops(null);
                }}
              >
                {f.cropApply}
              </Button>
            </>
          }
        >
          <CampaignCropEditor key={value.url} src={value.url} title={title} value={crops} onChange={setCrops} labels={labels} />
          {error && <Alert tone="danger" className="mt-3">{error}</Alert>}
        </Dialog>
      )}
    </div>
  );
}
