/**
 * Pictures of a wiki entry (phase P4), one at a time on its sheet, with
 * arrows to the others. Images are decrypted in the browser; secret images the reader
 * can't open show the veil, hidden ones are not there at all.
 */
import { useState } from 'react';
import Icon from '../base/Icon';
import { formatMessage } from '../../lib/ui/format';
import type { WikiGallerySlot } from '../../lib/wiki/entry';
import type { WikiImage } from '../../lib/wiki/images';
import { useWikiImage } from './useWikiImage';
import Veil from './Veil';
import type { CodexLabels, SecretView } from './shared';
import '../../styles/campaign.css';
import '../../styles/writing.css';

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
  const at = Math.min(index, slots.length - 1);
  const current = slots[at];
  const g = t.gallery;
  const turn = (step: number) => setIndex((at + step + slots.length) % slots.length);
  const arrow = (step: number, label: string) =>
    slots.length > 1 && (
      <button type="button" className="realm-btn realm-btn--icon shrink-0" aria-label={label} onClick={() => turn(step)}>
        <Icon name={step < 0 ? 'chevron-left' : 'chevron-right'} />
      </button>
    );
  return (
    <section>
      <h3 className="realm-section-title">
        {g.title}
        {slots.length > 1 && <span aria-live="polite">{formatMessage(g.imageOf, { index: at + 1, count: slots.length })}</span>}
      </h3>
      <figure className="grid justify-items-center gap-1">
        <div className="realm-codex-picture" style={{ width: current.kind === 'image' ? `min(100%, ${(30 * current.image.width) / current.image.height}rem)` : '100%' }}>
          {current.kind === 'image' ? (
            <div style={{ aspectRatio: `${current.image.width} / ${current.image.height}` }}>
              <WikiImageView key={current.image.path} image={current.image} t={g} className="h-full w-full" />
            </div>
          ) : (
            <Veil size={5} block seed={current.id} hint={current.hint} label={secretView.veilLabel} />
          )}
        </div>
        <figcaption className="flex w-full items-center justify-between gap-2">
          {arrow(-1, g.previous)}
          <span className="min-w-0 flex-1 text-center">
            {current.kind === 'image' ? (current.image.alt ?? '') : secretView.veilLabel}
            {current.kind === 'image' && current.secret && (
              <span className="flex items-center justify-center gap-2 text-2xs text-fg-secondary">
                <Icon name="eye" className="shrink-0 text-base" />
                {secretView.title(current.secret.audience)}
              </span>
            )}
          </span>
          {arrow(1, g.next)}
        </figcaption>
      </figure>
    </section>
  );
}
