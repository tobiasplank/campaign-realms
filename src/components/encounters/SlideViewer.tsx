/**
 * The presentation of an encounter (phase E3): one slide at a time, an
 * image with its text below, or a comic panel when there is no text. Every
 * reader pages through on their own with Back and Next.
 */
import { useEffect, useState } from 'react';
import Button from '../base/Button';
import Icon from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import type { Slide, SlideImage } from '../../lib/encounters/prepared';
import { loadWikiImageUrl } from '../../lib/wiki/images';
import { formatMessage } from '../../lib/ui/format';
import '../../styles/fight.css';

/** A decrypted slide image; a quiet placeholder while it loads or when it can't be read */
export function SlidePicture({ image, alt, className }: { image: SlideImage; alt: string; className?: string }) {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let active = true;
    setUrl(undefined);
    void loadWikiImageUrl(image).then((loaded) => active && setUrl(loaded));
    return () => {
      active = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only when the stored image changes, not with every new object
  }, [image.path, image.key]);
  if (!url) {
    return (
      <span className={`flex items-center justify-center bg-surface-sunken text-fg-faint ${className ?? ''}`} style={{ aspectRatio: `${image.width} / ${image.height}` }}>
        <Icon name={url === undefined ? 'loader' : 'image'} className={url === undefined ? 'animate-spin' : undefined} />
      </span>
    );
  }
  return <img src={url} alt={alt} width={image.width} height={image.height} className={className} />;
}

export default function SlideViewer({ slides, dictionary }: { slides: readonly Slide[]; dictionary: TranslationDictionary }) {
  const t = dictionary.encounters.lobby;
  const [index, setIndex] = useState(0);
  const at = Math.min(index, slides.length - 1);
  const slide = slides[at];
  if (!slide) return null;
  return (
    <figure className="space-y-3" aria-roledescription={t.presentation}>
      <div className="realm-slide" data-panel={slide.text ? undefined : 'comic'}>
        <SlidePicture image={slide.image} alt={slide.text ?? formatMessage(t.slideOf, { index: at + 1, count: slides.length })} className="realm-slide__image" />
      </div>
      {slide.text && <figcaption className="whitespace-pre-line font-serif text-lg text-fg">{slide.text}</figcaption>}
      {slides.length > 1 && (
        <div className="flex items-center justify-between gap-3">
          <Button size="sm" variant="secondary" icon="arrow-left" disabled={at === 0} onClick={() => setIndex(at - 1)}>
            {t.back}
          </Button>
          <span className="text-xs text-fg-muted" aria-live="polite">
            {formatMessage(t.slideOf, { index: at + 1, count: slides.length })}
          </span>
          <Button size="sm" variant="secondary" disabled={at === slides.length - 1} onClick={() => setIndex(at + 1)}>
            <span>{t.next}</span>
            <Icon name="arrow-right" />
          </Button>
        </div>
      )}
    </figure>
  );
}
