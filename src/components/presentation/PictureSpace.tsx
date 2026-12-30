/** What the campaign's pictures take of their shared room, and what of it lies here (plan 20261229_plan_picture_albums.md) */
import { useEffect, useState } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import type { Locale } from '../../i18n';
import type { OpenPicture } from '../../lib/presentation/store';
import { fetchPictureFiles, shares, type PictureFiles } from '../../lib/presentation/space';
import { formatBytes } from '../../lib/storage/quota';
import { formatMessage } from '../../lib/ui/format';
import '../../styles/table.css';

/** Looks again when the number of pictures changes, but not while some are being added */
export function usePictureFiles(campaignId: string, count: number, adding: boolean): PictureFiles | null {
  const [space, setSpace] = useState<PictureFiles | null>(null);
  useEffect(() => {
    if (adding) return;
    let active = true;
    fetchPictureFiles(campaignId).then(
      (files) => active && setSpace(files),
      // The page works without it
      (err: unknown) => console.error('[presentation] Loading the room for pictures failed:', err instanceof Error ? err.name : 'unknown'),
    );
    return () => {
      active = false;
    };
  }, [campaignId, count, adding]);
  return space;
}

interface Props {
  space: PictureFiles;
  pictures: readonly OpenPicture[];
  lang: Locale;
  t: TranslationDictionary['presentation'];
}

export default function PictureSpace({ space, pictures, lang, t }: Props) {
  const { here, other } = shares(space, pictures);
  const size = (bytes: number) => formatBytes(bytes, lang);
  const part = (bytes: number) => ({ width: `${space.limit > 0 ? Math.min(100, (bytes / space.limit) * 100) : 0}%` });
  return (
    <div className="space-y-2 text-xs text-fg-secondary">
      <p>{formatMessage(t.gallery.space, { used: size(space.used), limit: size(space.limit) })}</p>
      <div className="realm-picture-space" aria-hidden="true">
        <span data-part="here" style={part(here)} />
        <span data-part="other" style={part(other)} />
      </div>
      <ul className="realm-picture-space__parts text-2xs">
        <li data-part="here">{formatMessage(t.gallery.spaceHere, { size: size(here) })}</li>
        <li data-part="other">{formatMessage(t.gallery.spaceOther, { size: size(other) })}</li>
      </ul>
    </div>
  );
}
