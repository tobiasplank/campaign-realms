/**
 * The picture in the head of an NPC's page. DM roles upload one right there;
 * with a picture the button opens its dialog (another one, the visible part,
 * remove).
 */
import { useRef, useState, type ReactNode } from 'react';
import Icon from '../../base/Icon';
import { later } from '../../base/Later';
import PortraitImage from '../../character/PortraitImage';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/npcs';
import '../../../i18n/parts/npcPage';
import { CharacterApiError } from '../../../lib/characters/client';
import type { ImageCrop } from '../../../lib/images/crop';
import type { CharacterCardSection } from '../../../lib/rules/srd521/parse';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';

const NpcPictureDialog = later(() => import('./NpcPictureDialog'));

export interface PictureActions {
  /** The file as the member chose it */
  onUpload: (file: File) => Promise<void>;
  onCrop: (path: string, crops: { crop?: ImageCrop; cropTall?: ImageCrop }) => Promise<void>;
  onRemove: () => Promise<void>;
}

export default function NpcPicture({
  card,
  actions,
  frame = (picture) => picture,
  dictionary,
}: {
  card: Pick<CharacterCardSection, 'name' | 'portrait' | 'art'>;
  /** Null for everyone but DM roles */
  actions: PictureActions | null;
  /** Around the picture, which then is a button of its own (Heroic Inspiration) */
  frame?: (picture: ReactNode) => ReactNode;
  dictionary: TranslationDictionary;
}) {
  const t = dictionary.npcs;
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const alt = formatMessage(dictionary.characters.card.portraitAlt, { name: card.name || t.unnamed });
  const image = frame(<PortraitImage portrait={card.portrait} art={card.art} alt={alt} className="w-24 h-24 shrink-0" />);
  if (!actions) return image;

  const run = async (action: () => Promise<void>, message: string) => {
    setBusy(true);
    try {
      await action();
      showToast(message);
      return true;
    } catch (err) {
      console.error('[npc] Changing the picture failed:', err instanceof Error ? err.name : 'unknown');
      // Full storage and the like: the server says why in the page's language
      showToast(err instanceof CharacterApiError && err.status !== 500 && err.status !== 422 ? err.message : t.failedAction, 'danger');
      return false;
    } finally {
      setBusy(false);
    }
  };
  const choose = () => input.current?.click();
  const label = card.portrait ? dictionary.npcPage.picture : dictionary.npcPage.pictureAdd;
  return (
    <span className="relative inline-block shrink-0">
      {image}
      <button
        type="button"
        className="absolute top-18 -right-1.5 grid size-8 place-items-center rounded-full border border-line-gold bg-surface text-gold shadow hover:bg-surface-hover"
        aria-label={label}
        title={label}
        aria-haspopup={card.portrait ? 'dialog' : undefined}
        disabled={busy}
        onClick={() => (card.portrait ? setOpen(true) : choose())}
      >
        <Icon name={busy ? 'loader' : 'image'} className={busy ? 'animate-spin' : undefined} />
      </button>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void run(() => actions.onUpload(file), dictionary.npcPage.pictureSaved);
        }}
      />
      {open && card.portrait && (
        <NpcPictureDialog
          key={card.portrait.path}
          portrait={card.portrait}
          name={card.name || t.unnamed}
          busy={busy}
          onReplace={choose}
          onCrop={(path, crops) => run(() => actions.onCrop(path, crops), dictionary.npcPage.pictureSaved)}
          onRemove={() => run(actions.onRemove, dictionary.npcPage.pictureRemoved)}
          onClose={() => setOpen(false)}
          dictionary={dictionary}
        />
      )}
    </span>
  );
}
