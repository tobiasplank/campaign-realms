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
  const [chosen, setChosen] = useState<number | null>(null);

  const upload = async (files: FileList | null) => {
    const picked = [...(files ?? [])].slice(0, SLIDES_MAX - slides.length);
    if (picked.length === 0) return;
    setUploading(true);
    const added: Slide[] = [];
    for (const file of picked) {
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
    setChosen(index + by);
  };

  const at = chosen !== null && chosen < slides.length ? chosen : null;
  const slide = at === null ? null : slides[at];
  const number = { index: (at ?? 0) + 1 };

  return (
    <section className="space-y-3" aria-labelledby="slides-title">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h3 id="slides-title" className="realm-fight-heading">
          {t.title}
        </h3>
        {slides.length < SLIDES_MAX && (
          <>
            <input ref={input} type="file" accept="image/*" multiple className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(event) => void upload(event.target.files)} />
            <Button size="sm" icon="plus" busy={uploading} onClick={() => input.current?.click()}>
              {uploading ? t.uploading : t.add}
            </Button>
          </>
        )}
      </div>
      <p className="text-xs text-fg-secondary">{t.hint}</p>
      {slides.length > 0 && (
        <ol className="realm-slide-strip">
          {slides.map((item, index) => (
            <li key={item.image.path}>
              <button type="button" className="realm-slide-strip__slide" aria-expanded={index === at} aria-label={formatMessage(t.editNumber, { index: index + 1 })} onClick={() => setChosen(index === at ? null : index)}>
                <SlidePicture image={item.image} alt="" className="realm-slide-strip__picture" />
              </button>
            </li>
          ))}
        </ol>
      )}
      {slide && at !== null && (
        <div className="space-y-2">
          <TextField
            label={formatMessage(t.textOf, number)}
            value={slide.text ?? ''}
            onChange={(text) => onChange(slides.map((item, index) => (index === at ? { image: item.image, ...(text ? { text } : {}) } : item)))}
            rows={2}
            maxLength={SLIDE_TEXT_MAX}
            placeholder={t.textPlaceholder}
          />
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Button size="sm" icon="arrow-left" disabled={at === 0} onClick={() => move(at, -1)} aria-label={formatMessage(t.up, number)}>
              {t.earlier}
            </Button>
            <Button size="sm" icon="arrow-right" disabled={at === slides.length - 1} onClick={() => move(at, 1)} aria-label={formatMessage(t.down, number)}>
              {t.later}
            </Button>
            <Button
              size="sm"
              variant="danger"
              className="ml-auto"
              onClick={() => {
                onChange(slides.filter((_, index) => index !== at));
                setChosen(null);
              }}
            >
              {t.remove}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
