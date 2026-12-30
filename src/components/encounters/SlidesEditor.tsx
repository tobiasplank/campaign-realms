/**
 * Presentation of a prepared encounter (wizard step 1, phase E3): slides of
 * an image and an optional text, in order. Images are scaled to WebP,
 * encrypted with their own key and uploaded like wiki images (charged to
 * the campaign's quota). A slide without text shows as a comic panel.
 */
import { useRef, useState } from 'react';
import Button from '../base/Button';
import TextField from '../base/TextField';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import { SLIDE_TEXT_MAX, SLIDES_MAX, type Slide } from '../../lib/encounters/prepared';
import { uploadWikiImage } from '../../lib/wiki/imageUpload';
import { WikiImageError } from '../../lib/wiki/images';
import { showToast } from '../../lib/ui/toast';
import { formatMessage } from '../../lib/ui/format';
import { SlidePicture } from './SlideViewer';
import '../../styles/play.css';
import '../../styles/fight.css';

interface SlidesEditorProps {
  dictionary: TranslationDictionary;
  campaignId: string;
  slides: Slide[];
  onChange: (slides: Slide[]) => void;
}

export default function SlidesEditor({ dictionary, campaignId, slides, onChange }: SlidesEditorProps) {
  const t = dictionary.encounters.slides;
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const upload = async (files: FileList | null) => {
    const chosen = [...(files ?? [])].slice(0, SLIDES_MAX - slides.length);
    if (chosen.length === 0) return;
    setUploading(true);
    const added: Slide[] = [];
    for (const file of chosen) {
      try {
        added.push({ image: await uploadWikiImage(campaignId, file).then(({ path, key, width, height }) => ({ path, key, width, height })) });
      } catch (err) {
        console.error('[encounters] Uploading a slide failed:', err);
        const full = err instanceof WikiImageError && err.status === 413;
        showToast(full ? t.tooLarge : t.uploadFailed, full ? 'warning' : 'danger');
      }
    }
    setUploading(false);
    if (input.current) input.current.value = '';
    if (added.length > 0) onChange([...slides, ...added]);
  };

  const move = (index: number, by: -1 | 1) => {
    const next = [...slides];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    onChange(next);
  };

  return (
    <div className="space-y-3">
      <div>
        <span className="block text-sm font-medium text-fg">{t.title}</span>
        <p className="text-2xs text-fg-muted">{t.hint}</p>
      </div>
      {slides.length > 0 && (
        <ol className="space-y-3">
          {slides.map((slide, index) => (
            <li key={slide.image.path} className="realm-tile flex flex-col gap-3 p-3 sm:flex-row">
              <div className="w-full shrink-0 sm:w-40">
                <div className="realm-slide" data-panel={slide.text ? undefined : 'comic'}>
                  <SlidePicture image={slide.image} alt={formatMessage(t.slideNumber, { index: index + 1 })} className="realm-slide__image" />
                </div>
              </div>
              <div className="min-w-0 flex-1 space-y-2">
                <TextField
                  label={formatMessage(t.textOf, { index: index + 1 })}
                  value={slide.text ?? ''}
                  onChange={(text) => onChange(slides.map((item, at) => (at === index ? { image: item.image, ...(text ? { text } : {}) } : item)))}
                  rows={2}
                  maxLength={SLIDE_TEXT_MAX}
                  placeholder={t.textPlaceholder}
                />
                <div className="flex flex-wrap gap-1">
                  <Button size="sm" variant="ghost" icon="arrow-up" disabled={index === 0} onClick={() => move(index, -1)} aria-label={formatMessage(t.up, { index: index + 1 })} />
                  <Button size="sm" variant="ghost" icon="arrow-down" disabled={index === slides.length - 1} onClick={() => move(index, 1)} aria-label={formatMessage(t.down, { index: index + 1 })} />
                  <Button size="sm" variant="ghost" icon="trash" onClick={() => onChange(slides.filter((_, at) => at !== index))}>
                    {t.remove}
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
      {slides.length < SLIDES_MAX && (
        <>
          <input ref={input} type="file" accept="image/*" multiple className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(event) => void upload(event.target.files)} />
          <Button size="sm" variant="secondary" icon="image" busy={uploading} onClick={() => input.current?.click()}>
            {uploading ? t.uploading : t.add}
          </Button>
        </>
      )}
    </div>
  );
}
