import React, { useState, useRef } from 'react';
import Icon from '../../base/Icon';
import type { CampaignWizardFormData } from './types';
import {
  compressWithDualVariants,
  formatBytes,
  CAMPAIGN_THUMBNAIL_PRESET,
  PREVIEW_THUMBNAIL_PRESET,
  isImageFile,
} from '../../../lib/images/compressor';

interface StepBasicInfoProps {
  data: CampaignWizardFormData;
  onChange: (updates: Partial<CampaignWizardFormData>) => void;
  i18n: any;
}

const AVAILABLE_LANGUAGES = [
  { code: 'de', label: 'DE', name: 'Deutsch' },
  { code: 'en', label: 'EN', name: 'English' },
  { code: 'fr', label: 'FR', name: 'Français' },
  { code: 'es', label: 'ES', name: 'Español' },
  { code: 'it', label: 'IT', name: 'Italiano' },
];

export const StepBasicInfo: React.FC<StepBasicInfoProps> = ({ data, onChange, i18n }) => {
  const [isDragging, setIsDragging] = useState(false);
  const [isCompressing, setIsCompressing] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const t = i18n.campaignWizard;

  const handleTitleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    onChange({ title: e.target.value });
  };

  const handleDescriptionChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    onChange({ description: e.target.value });
  };

  const toggleLanguage = (code: string) => {
    const exists = data.languages.includes(code);
    if (exists) {
      if (data.languages.length <= 1) return; // Keep at least one
      onChange({ languages: data.languages.filter((l) => l !== code) });
    } else {
      onChange({ languages: [...data.languages, code] });
    }
  };

  const processImageFile = async (file: File) => {
    if (!isImageFile(file)) {
      setUploadError(t.validation.invalidImage);
      return;
    }

    setUploadError(null);
    setIsCompressing(true);

    try {
      // 1. Client-Side WebP Dual-Variant Compression (Full Hero + Thumbnail Preview)
      const dualResult = await compressWithDualVariants(
        file,
        CAMPAIGN_THUMBNAIL_PRESET,
        PREVIEW_THUMBNAIL_PRESET
      );

      onChange({
        thumbnailUrl: dualResult.full.previewUrl,
        thumbnailFile: dualResult.full.file,
        thumbnailStats: {
          originalSize: dualResult.full.originalSize,
          compressedSize: dualResult.full.compressedSize,
          ratio: dualResult.full.compressionRatio,
        },
      });

      // 2. Upload compressed files to Supabase Storage endpoint
      const formData = new FormData();
      formData.append('file', dualResult.full.file);
      formData.append('thumb', dualResult.thumbnail.file);

      const res = await fetch('/api/campaigns/upload-thumbnail', {
        method: 'POST',
        body: formData,
      });

      if (res.ok) {
        const json = await res.json();
        if (json.success && json.url) {
          onChange({ thumbnailUrl: json.url });
        }
      } else {
        // If upload endpoint is unavailable, we still preserve client-side preview
        console.warn('Cover upload to storage endpoint returned non-200. Using client preview.');
      }
    } catch (err: any) {
      console.error('Image compression error:', err);
      setUploadError(t.validation.compressionFailed);
    } finally {
      setIsCompressing(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      processImageFile(e.dataTransfer.files[0]);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      processImageFile(e.target.files[0]);
    }
  };

  const handleRemoveCover = () => {
    onChange({
      thumbnailUrl: '',
      thumbnailFile: null,
      thumbnailStats: null,
    });
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const isTitleInvalid = data.title.length > 0 && (data.title.length < 3 || data.title.length > 60);

  return (
    <div className="space-y-6">
      {/* Campaign Title */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <label className="text-sm font-medium tracking-wide text-fg flex items-center gap-1.5">
            <span>{t.fields.title}</span>
            <span style={{ color: 'var(--realm-text-accent)' }}>*</span>
          </label>
          <span
            className="text-xs transition-colors"
            style={{
              color: isTitleInvalid ? '#f87171' : 'var(--realm-text-subheading)',
            }}
          >
            {data.title.length} / 60
          </span>
        </div>
        <div className="relative">
          <input
            type="text"
            value={data.title}
            onChange={handleTitleChange}
            placeholder={t.fields.titlePlaceholder}
            maxLength={60}
            className="w-full px-4 py-2.5 rounded-lg text-sm transition-all outline-none"
            style={{
              backgroundColor: 'rgba(15, 23, 42, 0.85)',
              border: isTitleInvalid
                ? '1px solid #ef4444'
                : '1px solid var(--realm-border-default)',
              color: 'var(--realm-text-heading)',
            }}
          />
        </div>
        {isTitleInvalid && (
          <p className="mt-1.5 text-xs text-red-400">
            {data.title.length < 3 ? t.validation.titleMinLength : t.validation.titleMaxLength}
          </p>
        )}
      </div>

      {/* Description / Premise */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <label className="text-sm font-medium tracking-wide text-fg">
            {t.fields.description}
          </label>
          <span className="text-xs text-fg-faint">{data.description.length} / 2000</span>
        </div>
        <textarea
          rows={3}
          value={data.description}
          onChange={handleDescriptionChange}
          placeholder={t.fields.descriptionPlaceholder}
          maxLength={2000}
          className="w-full px-4 py-2.5 rounded-lg text-sm transition-all outline-none resize-none"
          style={{
            backgroundColor: 'rgba(15, 23, 42, 0.85)',
            border: '1px solid var(--realm-border-default)',
            color: 'var(--realm-text-heading)',
          }}
        />
      </div>

      {/* Languages */}
      <div>
        <label className="block text-sm font-medium tracking-wide text-fg mb-1">
          {t.fields.languages}
        </label>
        <p className="text-xs text-fg-muted mb-2.5">{t.fields.languagesHint}</p>
        <div className="flex flex-wrap gap-2">
          {AVAILABLE_LANGUAGES.map((lang) => {
            const isSelected = data.languages.includes(lang.code);
            return (
              <button
                type="button"
                key={lang.code}
                onClick={() => toggleLanguage(lang.code)}
                className="px-3.5 py-1.5 rounded-lg text-xs font-semibold tracking-wider uppercase transition-all flex items-center gap-1.5"
                style={{
                  backgroundColor: isSelected
                    ? 'rgba(45, 106, 79, 0.4)'
                    : 'rgba(15, 23, 42, 0.65)',
                  border: isSelected
                    ? '1px solid var(--realm-border-accent-strong)'
                    : '1px solid var(--realm-border-subtle)',
                  color: isSelected
                    ? 'var(--realm-text-brand-hover)'
                    : 'var(--realm-text-subheading)',
                  boxShadow: isSelected ? '0 0 10px rgba(82, 183, 136, 0.3)' : 'none',
                }}
              >
                <Icon name={isSelected ? 'check' : 'plus'} />
                <span>{lang.name} ({lang.label})</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Cover Image Upload (WebP Compressor) */}
      <div>
        <label className="block text-sm font-medium tracking-wide text-fg mb-1">
          {t.fields.thumbnail}
        </label>
        <p className="text-xs text-fg-muted mb-2.5">{t.fields.thumbnailHelp}</p>

        {data.thumbnailUrl ? (
          <div
            className="relative overflow-hidden rounded-xl p-3 border transition-all"
            style={{
              backgroundColor: 'rgba(15, 23, 34, 0.75)',
              borderColor: 'var(--realm-border-accent)',
            }}
          >
            <div className="relative aspect-video w-full rounded-lg overflow-hidden bg-slate-950/80 mb-3 border border-slate-800">
              <img
                src={data.thumbnailUrl}
                alt="Campaign Cover Preview"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/70 via-transparent to-transparent pointer-events-none" />
              
              {data.thumbnailStats && (
                <div
                  className="absolute bottom-2 left-2 px-2.5 py-1 rounded text-2xs font-semibold tracking-wider flex items-center gap-1.5 backdrop-blur-md"
                  style={{
                    backgroundColor: 'rgba(13, 40, 24, 0.85)',
                    color: 'var(--realm-text-accent)',
                    border: '1px solid var(--realm-border-accent)',
                  }}
                >
                  <Icon name="zap" />
                  <span>WebP</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatBytes(data.thumbnailStats.compressedSize)}</span>
                  <span>(-{data.thumbnailStats.ratio}%)</span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between">
              <span
                className="text-xs font-medium"
                style={{ color: 'var(--realm-text-accent)' }}
              >
                <Icon name="check" /> {t.fields.thumbnailOptimized}
              </span>
              <button
                type="button"
                onClick={handleRemoveCover}
                className="px-3 py-1 rounded-md text-xs font-medium text-rose-300 hover:text-rose-100 bg-rose-950/40 hover:bg-rose-900/60 border border-rose-800/50 transition-colors"
              >
                {t.fields.thumbnailRemove}
              </button>
            </div>
          </div>
        ) : (
          <div
            onDrop={handleDrop}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onClick={() => fileInputRef.current?.click()}
            className="relative cursor-pointer rounded-xl p-6 border-2 border-dashed transition-all text-center flex flex-col items-center justify-center gap-2 group"
            style={{
              backgroundColor: isDragging
                ? 'rgba(45, 106, 79, 0.2)'
                : 'rgba(15, 23, 34, 0.5)',
              borderColor: isDragging
                ? 'var(--realm-border-accent-strong)'
                : 'var(--realm-border-default)',
              boxShadow: isDragging ? '0 0 16px rgba(82, 183, 136, 0.35)' : 'none',
            }}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleFileChange}
              className="hidden"
            />
            
            <div
              className="w-12 h-12 rounded-full flex items-center justify-center transition-transform group-hover:scale-105"
              style={{
                backgroundColor: 'rgba(45, 106, 79, 0.25)',
                border: '1px solid var(--realm-border-accent)',
                color: 'var(--realm-text-accent)',
              }}
            >
              {isCompressing ? (
                <Icon name="loader" size={18} className="animate-spin" />
              ) : (
                <Icon name="image" size={20} />
              )}
            </div>

            <div>
              <p
                className="text-sm font-semibold transition-colors"
                style={{ color: 'var(--realm-text-heading)' }}
              >
                {isCompressing
                  ? (t.assetPipeline?.compressing || 'Optimizing WebP...')
                  : t.fields.thumbnailUploadPrompt}
              </p>
              <p className="text-xs text-fg-faint mt-1">
                PNG, JPEG, WebP • Max 1280x720
              </p>
            </div>
          </div>
        )}

        {uploadError && (
          <p className="mt-2 text-xs text-red-400">
            {uploadError}
          </p>
        )}
      </div>
    </div>
  );
};
