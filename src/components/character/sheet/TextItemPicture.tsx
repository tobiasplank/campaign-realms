/**
 * The picture of a text item in its details (plan
 * 20261221_plan_next_stage/06_text_items.md, phase 2), on the sheet and in
 * the overview of the DM roles.
 */
import Icon from '../../base/Icon';
import { useWikiImage } from '../../codex/useWikiImage';
import type { TextDetails } from '../../../lib/campaign/inventory';
import { formatMessage } from '../../../lib/ui/format';

export default function TextItemPicture({ image, name, label }: { image: NonNullable<TextDetails['image']>; name: string; label: string }) {
  const url = useWikiImage(image);
  return (
    <div className="flex h-56 items-center justify-center overflow-hidden rounded-lg border border-line-subtle bg-surface-sunken text-2xl text-fg-muted">
      {url ? <img src={url} alt={formatMessage(label, { item: name })} width={image.width} height={image.height} className="h-full w-full object-contain" /> : <Icon name={url === null ? 'image' : 'loader'} className={url === null ? undefined : 'animate-spin'} />}
    </div>
  );
}
