/** The picture of an NPC: another one, which part of it shows, or none */
import { useState } from 'react';
import Button from '../../base/Button';
import ConfirmButton from '../../base/ConfirmButton';
import Dialog from '../../base/Dialog';
import { later } from '../../base/Later';
import { usePortraitUrl } from '../../character/usePortraitUrl';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/imageUpload';
import '../../../i18n/parts/npcs';
import '../../../i18n/parts/npcPage';
import type { ImageCrop } from '../../../lib/images/crop';
import type { PortraitRef } from '../../../lib/rules/srd521/parse';
import { formatMessage } from '../../../lib/ui/format';

const ImageCropEditor = later(() => import('../../base/ImageCropEditor'), { spinner: true });

export default function NpcPictureDialog({
  portrait,
  name,
  busy,
  onReplace,
  onCrop,
  onRemove,
  onClose,
  dictionary,
}: {
  portrait: PortraitRef;
  name: string;
  busy: boolean;
  onReplace: () => void;
  /** Answers whether it was stored */
  onCrop: (path: string, crops: { crop?: ImageCrop; cropTall?: ImageCrop }) => Promise<boolean>;
  onRemove: () => Promise<boolean>;
  onClose: () => void;
  dictionary: TranslationDictionary;
}) {
  const t = dictionary.npcPage;
  const url = usePortraitUrl(portrait);
  const [crops, setCrops] = useState<{ avatar?: ImageCrop; portrait?: ImageCrop }>(() => ({ ...(portrait.crop ? { avatar: portrait.crop } : {}), ...(portrait.cropTall ? { portrait: portrait.cropTall } : {}) }));
  const [changed, setChanged] = useState(false);
  const save = async () => {
    if (!changed || (await onCrop(portrait.path, { ...(crops.avatar ? { crop: crops.avatar } : {}), ...(crops.portrait ? { cropTall: crops.portrait } : {}) }))) onClose();
  };
  return (
    <Dialog
      open
      title={formatMessage(t.pictureTitle, { name })}
      unsaved={changed}
      onClose={onClose}
      closeLabel={dictionary.ui.close}
      footer={
        <>
          <ConfirmButton icon="trash" tone="danger-hover" confirmLabel={t.pictureRemoveConfirm} disabled={busy} onConfirm={async () => void ((await onRemove()) && onClose())}>
            {dictionary.imageUpload.remove}
          </ConfirmButton>
          <Button variant="secondary" size="sm" icon="image" disabled={busy} onClick={onReplace}>
            {t.pictureReplace}
          </Button>
          <Button variant="primary" size="sm" icon="check" busy={busy} onClick={() => void save()}>
            {dictionary.imageUpload.doneCrop}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {portrait.shared && <p className="text-xs text-fg-muted">{t.pictureSharedHint}</p>}
        {url && (
          <ImageCropEditor
            src={url}
            alt=""
            uses={['avatar', 'portrait'] as const}
            value={crops}
            onChange={(next) => {
              setCrops(next);
              setChanged(true);
            }}
            labels={dictionary.imageUpload}
          />
        )}
      </div>
    </Dialog>
  );
}
