/**
 * The small picture of a release note in lists and cards, and the painting
 * behind the title of the dialogs that show notes (redesign, plan
 * documentation/20261230_plan_redesign_foundation.md). Styles: releases.css,
 * brought by what shows them.
 */
import Artwork from '../base/Artwork';
import { artFor } from '../../lib/art';
import type { DialogSlide } from '../../lib/releases/notes';

export default function NotePicture({ slide: { art, image, alt = '' }, sizes }: { slide: Pick<DialogSlide, 'art' | 'image' | 'alt'>; sizes: string }) {
  const painting = art && artFor(art);
  if (!image && !painting) return null;
  return (
    <span className="realm-note-media">
      {image ? <img src={image} alt={alt} loading="lazy" decoding="async" /> : art && <Artwork id={art} sizes={sizes} />}
    </span>
  );
}

export const NoteScene = () => <Artwork id="banner-coast" className="realm-note-scene" sizes="(min-width: 40rem) 72rem, 100vw" />;
