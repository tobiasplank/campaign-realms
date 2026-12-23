/**
 * ImageUploadField: drop zone that compresses an image to WebP in the browser
 * (full size plus a small preview variant) and uploads both to `uploadUrl`.
 *
 * Used for campaign covers; character portraits will reuse it with another
 * preset. The stored value is only ever the URL returned by the server, never
 * a local blob URL, so a failed upload cannot leave a broken image behind.
 * With `cropUses`, the visible part per use is chosen without changing the
 * file (phase F8); a new upload starts without crops.
 */
import { later } from './Later';
import { apiFetch } from '../../lib/api/request';
import { useId, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import Icon from './Icon';
import Button from './Button';
import Alert from './Alert';
import { cropStyle, type ImageCrops, type ImageUse } from '../../lib/images/crop';
import {
  compressWithDualVariants,
  isImageFile,
  type CompressionOptions,
} from '../../lib/images/compressor';
import { formatBytes } from '../../lib/storage/quota';
import type { TranslationDictionary } from '../../i18n/en';
import { readAnswer } from '../../lib/api/client';

// Loaded when they are shown (fix plan S8)
const ImageCropEditor = later(() => import('./ImageCropEditor'), { spinner: true });

export interface ImageUploadValue {
  url: string;
  stats?: {
    originalSize: number;
    compressedSize: number;
    ratio: number;
  } | null;
  /** Visible part per use, as fractions of the uploaded image */
  crops?: ImageCrops;
}

interface ImageUploadFieldProps {
  label: string;
  help?: string;
  value: ImageUploadValue;
  onChange: (value: ImageUploadValue) => void;
  uploadUrl: string;
  preset: CompressionOptions;
  previewPreset: CompressionOptions;
  labels: TranslationDictionary['imageUpload'];
  aspect?: 'video' | 'square';
  /** Uses whose crop can be adjusted; the preview shows the first */
  cropUses?: readonly ImageUse[];
}

export default function ImageUploadField({
  label,
  help,
  value,
  onChange,
  uploadUrl,
  preset,
  previewPreset,
  labels,
  aspect = 'video',
  cropUses,
}: ImageUploadFieldProps) {
  const [cropping, setCropping] = useState(false);
  const id = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const formats = labels.formats
    .replace('{width}', String(preset.maxWidth ?? ''))
    .replace('{height}', String(preset.maxHeight ?? ''));

  const processFile = async (file: File) => {
    if (!isImageFile(file)) {
      setError(labels.invalidImage);
      return;
    }

    setError(null);
    setIsBusy(true);

    try {
      const result = await compressWithDualVariants(file, preset, previewPreset);
      URL.revokeObjectURL(result.full.previewUrl);
      URL.revokeObjectURL(result.thumbnail.previewUrl);

      const formData = new FormData();
      formData.append('file', result.full.file);
      formData.append('thumb', result.thumbnail.file);

      const response = await apiFetch(uploadUrl, { method: 'POST', body: formData });
      const answer = await readAnswer(response);
      const url = answer.text('url');

      if (!response.ok || !answer.flag('success') || !url) {
        // Quota and rate limits come with a translated message from the server.
        const limitHit = response.status === 413 || response.status === 429;
        setError((limitHit && answer.text('error')) || labels.uploadFailed);
        return;
      }

      setCropping(false);
      onChange({
        url,
        crops: {},
        stats: {
          originalSize: result.full.originalSize,
          compressedSize: result.full.compressedSize,
          ratio: result.full.compressionRatio,
        },
      });
    } catch (err) {
      console.error('Image compression or upload failed:', err);
      setError(labels.compressionFailed);
    } finally {
      setIsBusy(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const handleDrop = (event: DragEvent) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) void processFile(file);
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      fileInput.current?.click();
    }
  };

  const aspectClass = aspect === 'square' ? 'aspect-square max-w-xs' : 'aspect-video';

  return (
    <div className="space-y-2">
      <div>
        <span id={`${id}-label`} className="block text-sm font-medium text-fg">
          {label}
        </span>
        {help && <p className="text-xs text-fg-muted mt-0.5">{help}</p>}
      </div>

      {value.url ? (
        <div className="rounded-xl p-3 border border-line-accent realm-surface space-y-3">
          <div className={`relative w-full rounded-lg overflow-hidden border border-line-subtle bg-surface-sunken ${aspectClass}`}>
            <img src={value.url} alt={labels.previewAlt} className="w-full h-full object-cover" style={cropUses ? cropStyle(value.crops?.[cropUses[0]]) : undefined} />
            {value.stats && (
              <span className="absolute bottom-2 left-2 px-2.5 py-1 rounded text-2xs font-semibold flex items-center gap-1.5 bg-surface border border-line-accent text-accent">
                <Icon name="zap" />
                {/* eslint-disable-next-line no-restricted-syntax -- a format name, the same in every language */}
                <span>WebP</span>
                <span aria-hidden="true">·</span>
                <span>{formatBytes(value.stats.compressedSize, document.documentElement.lang)}</span>
                <span>(-{value.stats.ratio}%)</span>
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs font-medium text-accent flex items-center gap-1.5">
              <Icon name="check" />
              {labels.optimized}
            </span>
            <div className="flex flex-wrap gap-2">
              {cropUses && cropUses.length > 0 && (
                <Button variant="secondary" size="sm" icon={cropping ? 'check' : 'image'} onClick={() => setCropping((open) => !open)} aria-expanded={cropping}>
                  {cropping ? labels.doneCrop : labels.adjustCrop}
                </Button>
              )}
              <Button
                variant="danger"
                size="sm"
                icon="trash"
                onClick={() => {
                  setCropping(false);
                  onChange({ url: '', stats: null, crops: {} });
                }}
              >
                {labels.remove}
              </Button>
            </div>
          </div>
          {cropping && cropUses && (
            <ImageCropEditor src={value.url} alt={labels.previewAlt} uses={cropUses} value={value.crops ?? {}} onChange={(crops) => onChange({ ...value, crops })} labels={labels} />
          )}
        </div>
      ) : (
        <div
          role="button"
          tabIndex={0}
          aria-labelledby={`${id}-label`}
          aria-busy={isBusy || undefined}
          data-dragging={isDragging ? 'true' : 'false'}
          className="realm-dropzone group"
          onClick={() => !isBusy && fileInput.current?.click()}
          onKeyDown={handleKeyDown}
          onDragOver={(event) => {
            event.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={(event) => {
            event.preventDefault();
            setIsDragging(false);
          }}
          onDrop={handleDrop}
        >
          <input
            ref={fileInput}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            tabIndex={-1}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void processFile(file);
            }}
          />
          <span className="w-12 h-12 rounded-full flex items-center justify-center bg-brand/15 border border-line-accent text-accent">
            {isBusy ? <Icon name="loader" size={20} className="animate-spin" /> : <Icon name="image" size={20} />}
          </span>
          <span className="text-sm font-semibold text-heading">{isBusy ? labels.compressing : labels.prompt}</span>
          <span className="text-2xs text-fg-faint">{formats}</span>
        </div>
      )}

      {error && <Alert tone="danger">{error}</Alert>}
    </div>
  );
}
