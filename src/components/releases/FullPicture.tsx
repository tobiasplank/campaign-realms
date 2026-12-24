/**
 * The picture of a release note that a click opens in full size (plan 04,
 * section 11: FB-14), in a dialog above the one it stands in. Drawings of
 * empty states keep their brush edge and don't open.
 * Its styles (releases.css) come with what shows it: importing them here would
 * put them on every page that can open the "What's new" dialog.
 */
import { useEffect, useRef, useState } from 'react';
import Artwork from '../base/Artwork';
import Icon from '../base/Icon';
import { artFor } from '../../lib/art';
import type { TranslationDictionary } from '../../i18n/en';
import type { DialogSlide } from '../../lib/releases/notes';

interface Props {
  slide: Pick<DialogSlide, 'art' | 'image' | 'alt'>;
  labels: TranslationDictionary['versions']['view'];
}

export default function FullPicture({ slide: { art, image, alt = '' }, labels }: Props) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open) dialog.current?.showModal();
    else dialog.current?.close();
  }, [open]);

  const painting = art && artFor(art);
  if (!image && !painting) return null;
  if (painting && painting.kind === 'empty' && art) return <Artwork id={art} brush eager sizes="(min-width: 60rem) 40rem, 100vw" />;
  const picture = (sizes: string) => (image ? <img src={image} alt={alt} decoding="async" /> : art && <Artwork id={art} eager sizes={sizes} />);
  return (
    <>
      <button type="button" className="realm-note-picture" aria-label={[labels.openPicture, alt].filter(Boolean).join(': ')} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {picture('(min-width: 60rem) 40rem, 100vw')}
        <span className="realm-note-picture__hint">
          <Icon name="maximize" />
          {labels.fullSize}
        </span>
      </button>
      {/* eslint-disable-next-line jsx-a11y-x/click-events-have-key-events, jsx-a11y-x/no-noninteractive-element-interactions -- a click on the backdrop closes too; Escape and the picture's button do the same */}
      <dialog
        ref={dialog}
        className="realm-dialog realm-note-full"
        aria-label={alt || labels.fullSize}
        onCancel={(event) => {
          // Escape closes the picture, never the dialog below it
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
        }}
        onClick={(event) => {
          event.stopPropagation();
          setOpen(false);
        }}
      >
        {open && (
          <button type="button" aria-label={labels.closePicture}>
            {picture('100vw')}
          </button>
        )}
      </dialog>
    </>
  );
}
