/**
 * Gallery of a wiki entry (phase P4): a large image with a strip of
 * previews. Images are decrypted in the browser; secret images the reader
 * can't open show the veil, hidden ones are not there at all.
 */
import { useEffect, useState } from 'react';
import Icon from '../base/Icon';
import { formatMessage } from '../../lib/ui/format';
import type { WikiGallerySlot } from '../../lib/wiki/entry';
import { loadWikiImageUrl, type WikiImage } from '../../lib/wiki/images';
import { Veil } from './WikiDocView';
import type { CodexLabels, SecretView } from './shared';

/** Object URL of a decrypted image: undefined while loading, null when it can't be opened */
export function useWikiImage(image: WikiImage | null): string | null | undefined {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (!image) return;
    let active = true;
    setUrl(undefined);
    void loadWikiImageUrl(image).then((result) => {
      if (active) setUrl(result);
    });
    return () => {
      active = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only when the stored image changes, not with every new object
  }, [image?.path, image?.key]);
  return url;
}

export function WikiImageView({ image, t, className, fit = 'contain' }: { image: WikiImage; t: CodexLabels['gallery']; className: string; /** 'cover' fills the box (previews) */ fit?: 'contain' | 'cover' }) {
  const url = useWikiImage(image);
  if (url === undefined) {
    return (
      <div className={`flex items-center justify-center gap-2 bg-surface-sunken text-xs text-fg-muted ${className}`} role="status">
        <Icon name="loader" className="animate-spin" />
        <span className="sr-only">{t.loading}</span>
      </div>
    );
  }
  if (url === null) {
    return (
      <div className={`flex items-center justify-center bg-surface-sunken text-xs text-fg-muted ${className}`}>
        <Icon name="image" />
        <span className="sr-only">{t.unavailable}</span>
      </div>
    );
  }
  return <img src={url} alt={image.alt ?? ''} width={image.width} height={image.height} className={`${fit === 'cover' ? 'object-cover' : 'object-contain'} ${className}`} />;
}

interface WikiGalleryProps {
  slots: readonly WikiGallerySlot[];
  t: CodexLabels;
  secretView: SecretView;
}

export default function WikiGallery({ slots, t, secretView }: WikiGalleryProps) {
  const [index, setIndex] = useState(0);
  if (slots.length === 0) return null;
  const current = slots[Math.min(index, slots.length - 1)];
  const g = t.gallery;
  return (
    <section aria-label={g.label} className="space-y-2">
      <figure className="overflow-hidden rounded-lg border border-line-subtle bg-surface-sunken">
        {current.kind === 'image' ? (
          <WikiImageView image={current.image} t={g} className="h-80 w-full sm:h-96" />
        ) : (
          <div className="p-3">
            <Veil size={5} block seed={current.id} hint={current.hint} label={secretView.veilLabel} />
          </div>
        )}
        <figcaption className="flex flex-wrap items-center justify-between gap-2 border-t border-line-subtle px-3 py-2 text-2xs text-fg-muted">
          <span>{current.kind === 'image' ? (current.image.alt ?? '') : secretView.veilLabel}</span>
          <span className="flex items-center gap-2">
            {current.kind === 'image' && current.secret && (
              <span className="inline-flex items-center gap-1 text-gold" title={secretView.title(current.secret.audience)}>
                <Icon name="eye-off" />
                <span className="sr-only">{secretView.title(current.secret.audience)}</span>
              </span>
            )}
            {slots.length > 1 && formatMessage(g.imageOf, { index: Math.min(index, slots.length - 1) + 1, count: slots.length })}
          </span>
        </figcaption>
      </figure>
      {slots.length > 1 && (
        <ul className="flex gap-2 overflow-x-auto pb-1">
          {slots.map((slot, at) => (
            <li key={slot.kind === 'image' ? slot.image.path : slot.id}>
              <button
                type="button"
                className={`block h-16 w-20 overflow-hidden rounded-md border ${at === index ? 'border-line-accent' : 'border-line-subtle'}`}
                aria-label={formatMessage(g.showImage, { index: at + 1 })}
                aria-current={at === index}
                onClick={() => setIndex(at)}
              >
                {slot.kind === 'image' ? <WikiImageView image={slot.image} t={g} className="h-full w-full" fit="cover" /> : <Veil size={1} block fill seed={slot.id} label={secretView.veilLabel} />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
