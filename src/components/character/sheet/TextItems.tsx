/**
 * Text items of the inventory tab (plan 20261221_plan_next_stage/06_text_items.md,
 * phase 2): the details of one, and the form that writes one down or changes
 * it. A text item is a name with a quantity, a description and a picture; it
 * has no values. Everything stands in the inventory ledger, so the item
 * keeps its details when it is given away, traded or stored.
 *
 * A change takes all pieces and adds them again under the new name and with
 * the new details, in one entry. The entry's id belongs to the open form: a
 * second click, or a retry after a lost answer, counts once.
 */
import { useEffect, useRef, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import DetailDrawer from '../../base/DetailDrawer';
import Dialog from '../../base/Dialog';
import Icon from '../../base/Icon';
import NumberStepper from '../../base/NumberStepper';
import TextField from '../../base/TextField';
import { useWikiImage } from '../../codex/useWikiImage';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import { INVENTORY_LIMITS, itemKey, textMark, type HeldItem, type ItemChange, type TextDetails } from '../../../lib/campaign/inventory';
import { uuidV7 } from '../../../lib/crypto/campaignContent';
import { isImageFile } from '../../../lib/images/compressor';
import { uploadWikiImage } from '../../../lib/wiki/imageUpload';
import { WikiImageError } from '../../../lib/wiki/images';
import { rememberTextItem } from '../../../lib/items/textItemHandoff';
import { formatMessage } from '../../../lib/ui/format';
import { showToast, showUndoToast } from '../../../lib/ui/toast';
import { useDelayedFlag } from '../../../lib/ui/useDelayedFlag';
import type { InventoryLedgerView } from '../useInventoryLedger';
import TextItemPicture from './TextItemPicture';

type TextItem = Extract<HeldItem, { name: string }>;
type Picture = NonNullable<TextDetails['image']>;

/** `line`: ledger key of the item held (`itemKey`); null in the form writes a new one down */
export type TextItemView = { kind: 'details'; line: string } | { kind: 'form'; line: string | null; changeId: string };

/** Longest side of a picture: small enough for the limit of players' pictures */
const PICTURE_EDGE = 1024;

const findText = (items: readonly HeldItem[], line: string) => items.find((item): item is TextItem => 'name' in item && itemKey(item) === line) ?? null;
/** The line held that a draft would be counted to: same name, same details */
const sameText = (items: readonly HeldItem[], draft: TextItem) =>
  items.find((item): item is TextItem => 'name' in item && item.name.toLocaleLowerCase() === draft.name.toLocaleLowerCase() && textMark(item) === textMark(draft)) ?? null;

interface TextItemsProps {
  view: TextItemView;
  onView: (view: TextItemView | null) => void;
  items: readonly HeldItem[];
  /** What open offers leave */
  available: readonly HeldItem[];
  ledger: InventoryLedgerView | null;
  onRemove: (item: HeldItem) => void;
  /** Starts a gift with the item; null where nobody can get one */
  onGive: ((item: HeldItem) => void) | null;
  /** Lines a request for a real item already names */
  asked: readonly string[];
  /** Asks a DM role for a real item in its place; null where nobody may ask */
  onAsk: ((item: TextItem) => void) | null;
  dictionary: TranslationDictionary;
  lang: string;
}

export default function TextItems({ view, onView, items, available, ledger, onRemove, onGive, asked, onAsk, dictionary }: TextItemsProps) {
  const t = dictionary.characters.equipment.textItems;
  const item = view.line === null ? null : findText(items, view.line);
  const gone = view.line !== null && item === null;
  // Taken away or renamed elsewhere while it was open
  useEffect(() => {
    if (gone) onView(null);
  }, [gone, onView]);
  if (gone) return null;

  if (view.kind === 'form') {
    return ledger?.writeText ? <TextItemForm key={view.changeId} campaignId={ledger.campaignId} item={item} changeId={view.changeId} items={items} write={ledger.writeText} undo={ledger.undo} freePictures={ledger.freePictures} onClose={() => onView(null)} dictionary={dictionary} /> : null;
  }
  if (!item) return null;
  const offered = (findText(available, itemKey(item))?.quantity ?? 0) < item.quantity;
  return (
    <DetailDrawer
      open
      title={item.name}
      subtitle={item.quantity > 1 ? `${t.tag} · ${formatMessage(t.pieces, { count: item.quantity })}` : t.tag}
      onClose={() => onView(null)}
      closeLabel={dictionary.ui.close}
      footer={
        ledger && !ledger.readOnly && (
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant="ghost"
              size="sm"
              icon="trash"
              tone="danger-hover"
              disabled={offered}
              onClick={() => {
                onView(null);
                onRemove(item);
              }}
            >
              {t.throwAway}
            </Button>
            {onGive && (
              <Button
                variant="ghost"
                size="sm"
                icon="gift"
                disabled={offered}
                onClick={() => {
                  onView(null);
                  onGive(item);
                }}
              >
                {t.give}
              </Button>
            )}
            {ledger.textBoardHref && (
              <Button
                variant="primary"
                size="sm"
                icon="swap"
                disabled={offered}
                onClick={() => {
                  rememberTextItem(ledger.campaignId, { mode: 'replace', held: [{ holder: ledger.characterId, name: item.name, mark: textMark(item) }] });
                  window.location.assign(ledger.textBoardHref!);
                }}
              >
                {t.replace}
              </Button>
            )}
            {ledger.writeText && (
              <Button variant="secondary" size="sm" icon="pencil" disabled={offered} onClick={() => onView({ kind: 'form', line: itemKey(item), changeId: uuidV7() })}>
                {t.edit}
              </Button>
            )}
          </div>
        )
      }
    >
      <div className="space-y-4">
        {item.image && <TextItemPicture image={item.image} name={item.name} label={t.pictureOf} />}
        <p className={`whitespace-pre-wrap break-words text-sm ${item.text ? 'text-fg-secondary' : 'text-fg-muted'}`}>{item.text ?? t.noDescription}</p>
        <p className="flex items-start gap-2 text-2xs text-fg-muted">
          <Icon name="info" className="mt-0.5 shrink-0" />
          {t.noEffect}
        </p>
        {onAsk && !offered && (
          <section className="realm-surface space-y-3 p-4">
            <p className="flex items-start gap-2 text-sm text-fg-secondary">
              <Icon name={asked.includes(itemKey(item)) ? 'hourglass' : 'heart-handshake'} className="mt-0.5 shrink-0 text-accent" />
              {asked.includes(itemKey(item)) ? t.askPending : t.askText}
            </p>
            {!asked.includes(itemKey(item)) && (
              <Button
                variant="secondary"
                size="sm"
                icon="send"
                onClick={() => {
                  onView(null);
                  onAsk(item);
                }}
              >
                {t.askFor}
              </Button>
            )}
          </section>
        )}
        {offered && (
          <p className="flex items-start gap-2 text-2xs text-warning">
            <Icon name="handshake" className="mt-0.5 shrink-0" />
            {t.offered}
          </p>
        )}
      </div>
    </DetailDrawer>
  );
}

interface FormProps {
  campaignId: string;
  item: TextItem | null;
  changeId: string;
  items: readonly HeldItem[];
  write: (changeId: string, items: ItemChange[]) => Promise<string | null>;
  undo: (entryId: string) => Promise<void>;
  freePictures: (all: boolean) => Promise<number>;
  onClose: () => void;
  dictionary: TranslationDictionary;
}

function TextItemForm({ campaignId, item: opened, changeId, items, write, undo, freePictures, onClose, dictionary }: FormProps) {
  const t = dictionary.characters.equipment.textItems;
  // The item as it was when the form opened: live reloads don't change what is typed
  const [item] = useState(opened);
  const [name, setName] = useState(item?.name ?? '');
  const [quantity, setQuantity] = useState(item?.quantity ?? 1);
  const [text, setText] = useState(item?.text ?? '');
  const [stored, setStored] = useState<Picture | null>(item?.image ?? null);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const busy = useDelayedFlag(saving);
  // An uploaded picture is kept for another try, so it is never uploaded twice
  const uploaded = useRef<{ file: File; image: Picture } | null>(null);

  const trimmed = name.trim();
  const draft: TextItem = { name: trimmed, quantity, ...(text.trim() ? { text: text.trim() } : {}), ...(stored ? { image: stored } : {}) };
  // A new picture always makes an item of its own
  const same = trimmed && !file ? sameText(items, draft) : null;
  const other = same && !(item && itemKey(same) === itemKey(item)) ? same : null;
  const names = items.filter((entry) => 'name' in entry).length;
  const full = !item && !other && names >= INVENTORY_LIMITS.textItems;

  const picture = async (): Promise<Picture | null> => {
    if (!file) return stored;
    if (uploaded.current?.file !== file) {
      await freePictures(false);
      const image = await upload(campaignId, file).catch(async (err: unknown) => {
        // Full: pictures of items thrown away long ago may still take the room
        if (!(err instanceof WikiImageError) || err.status !== 413 || (await freePictures(true)) === 0) throw err;
        return upload(campaignId, file);
      });
      uploaded.current = { file, image };
    }
    return uploaded.current.image;
  };

  const save = async () => {
    if (!trimmed || full || saving) return;
    setSaving(true);
    setError(null);
    let image: Picture | null;
    try {
      image = await picture();
    } catch (err) {
      console.error('[inventory] Storing the picture of a text item failed:', err);
      setError(err instanceof WikiImageError && err.status === 413 && err.message ? err.message : t.pictureFailed);
      setSaving(false);
      return;
    }
    try {
      const { image: _stored, ...rest } = draft;
      const change: ItemChange = { ...rest, ...(image ? { image } : {}) };
      const id = await write(changeId, [...(item ? [{ name: item.name, quantity: -item.quantity, ...(textMark(item) ? { mark: textMark(item) } : {}) }] : []), change]);
      const done = formatMessage(item ? t.saved : t.created, { item: trimmed });
      if (id) showUndoToast(done, () => undo(id));
      else showToast(done);
      onClose();
    } catch (err) {
      console.error('[inventory] Storing a text item failed:', err);
      setError(t.failed);
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      title={item ? t.editTitle : t.createTitle}
      unsaved={file !== null || stored !== (item?.image ?? null)}
      description={t.intro}
      onClose={onClose}
      closeLabel={dictionary.ui.close}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t.cancel}
          </Button>
          <Button variant="primary" icon="check" busy={busy} disabled={!trimmed || full || saving} onClick={() => void save()}>
            {item ? t.save : t.create}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <TextField label={t.name} required value={name} onChange={setName} maxLength={INVENTORY_LIMITS.name} hint={other ? formatMessage(t.same, { item: other.name }) : undefined} error={full ? formatMessage(t.limit, { count: INVENTORY_LIMITS.textItems }) : null} />
        <div className="space-y-1.5">
          <p className="text-sm font-medium text-fg">{t.quantity}</p>
          <NumberStepper label={t.quantity} decreaseLabel={t.less} increaseLabel={t.more} value={quantity} min={1} max={INVENTORY_LIMITS.quantity} onChange={setQuantity} typeable />
        </div>
        <TextField label={t.description} rows={4} showCounter maxLength={INVENTORY_LIMITS.text} value={text} onChange={setText} />
        <PictureField
          stored={stored}
          file={file}
          name={trimmed}
          onChange={(next) => {
            setFile(next);
            setStored(null);
          }}
          dictionary={dictionary}
        />
        {error && <Alert tone="danger">{error}</Alert>}
      </div>
    </Dialog>
  );
}

const upload = async (campaignId: string, file: File): Promise<Picture> => {
  const { path, key, width, height } = await uploadWikiImage(campaignId, file, PICTURE_EDGE);
  return { path, key, width, height };
};

/** The optional picture: choose, drop, replace or remove; it is uploaded when the form is saved */
function PictureField({ stored, file, name, onChange, dictionary }: { stored: Picture | null; file: File | null; name: string; onChange: (file: File | null) => void; dictionary: TranslationDictionary }) {
  const t = dictionary.characters.equipment.textItems;
  const input = useRef<HTMLInputElement>(null);
  const [invalid, setInvalid] = useState(false);
  const [over, setOver] = useState(false);
  const storedUrl = useWikiImage(file ? null : stored);
  const [fileUrl, setFileUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file) {
      setFileUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setFileUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const choose = async (chosen: File | undefined) => {
    if (input.current) input.current.value = '';
    if (!chosen) return;
    // A file that names itself a picture may still be broken
    const readable = isImageFile(chosen) && (await createImageBitmap(chosen).then((bitmap) => (bitmap.close(), true)).catch(() => false));
    setInvalid(!readable);
    if (readable) onChange(chosen);
  };
  const url = file ? fileUrl : stored ? storedUrl : null;

  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium text-fg">{t.picture}</p>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" tabIndex={-1} aria-hidden="true" onChange={(event) => void choose(event.target.files?.[0])} />
      {file || stored ? (
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex h-20 w-20 shrink-0 items-center justify-center realm-painted-picture overflow-hidden bg-surface-sunken text-fg-muted">
            {url ? <img src={url} alt={formatMessage(t.pictureOf, { item: name })} className="h-full w-full object-cover" /> : <Icon name="image" />}
          </span>
          <Button variant="secondary" size="sm" icon="image" onClick={() => input.current?.click()}>
            {t.pictureReplace}
          </Button>
          <Button variant="ghost" size="sm" icon="trash" onClick={() => onChange(null)}>
            {t.pictureRemove}
          </Button>
        </div>
      ) : (
        <button
          type="button"
          className="realm-dropzone w-full"
          data-dragging={over}
          onClick={() => input.current?.click()}
          onDragOver={(event) => {
            event.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(event) => {
            event.preventDefault();
            setOver(false);
            void choose(event.dataTransfer.files[0]);
          }}
        >
          <span className="flex items-center justify-center gap-2 text-xs text-fg-muted">
            <Icon name="upload" />
            {t.picturePrompt}
          </span>
        </button>
      )}
      {invalid && <Alert tone="danger">{t.pictureInvalid}</Alert>}
    </div>
  );
}
