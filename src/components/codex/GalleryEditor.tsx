/**
 * Gallery of an entry in the editor (phase P4): add images (scaled and
 * encrypted in the browser), describe, reorder and remove them, and choose
 * who sees each one. Removed files are deleted when the entry is saved.
 */
import { useRef, useState } from 'react';
import ActionMenu from '../base/ActionMenu';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import PictureRow from '../base/PictureRow';
import TextField from '../base/TextField';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import type { WikiGallerySlot } from '../../lib/wiki/entry';
import { uploadWikiImage } from '../../lib/wiki/imageUpload';
import { WikiImageError, WIKI_IMAGE_LIMITS } from '../../lib/wiki/images';
import EntryPicture from './EntryPicture';
import { WikiImageView } from './WikiGallery';
import SecretScope from './SecretScope';
import type { CodexLabels, SecretView } from './shared';
import '../../styles/writing.css';
import '../../styles/campaign.css';

interface GalleryEditorProps {
  campaignId: string;
  slots: WikiGallerySlot[];
  onChange: (slots: WikiGallerySlot[]) => void;
  secretView: SecretView;
  newId: () => string;
  t: CodexLabels;
  closeLabel: string;
}

export default function GalleryEditor({ campaignId, slots, onChange, secretView, newId, t, closeLabel }: GalleryEditorProps) {
  const g = t.gallery;
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  /** The image whose dialog is open */
  const [open, setOpen] = useState<number | null>(null);

  const add = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    const added: WikiGallerySlot[] = [];
    for (const file of [...files].slice(0, WIKI_IMAGE_LIMITS.gallery - slots.length)) {
      try {
        added.push({ kind: 'image', image: await uploadWikiImage(campaignId, file) });
      } catch (err) {
        console.error('[codex] Uploading an image failed:', err);
        const full = err instanceof WikiImageError && err.status === 413;
        showToast(full ? g.quota : g.failed, full ? 'warning' : 'danger');
      }
    }
    setUploading(false);
    if (added.length > 0) onChange([...slots, ...added]);
    if (input.current) input.current.value = '';
  };

  const move = (index: number, by: -1 | 1) => {
    const next = [...slots];
    const [slot] = next.splice(index, 1);
    next.splice(index + by, 0, slot);
    onChange(next);
  };
  const replace = (index: number, slot: WikiGallerySlot) => onChange(slots.map((current, at) => (at === index ? slot : current)));
  const shown = open === null ? undefined : slots[open];

  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h2 className="realm-section-title mb-0">{g.title}</h2>
        <Button type="button" variant="ghost" icon="plus" busy={uploading} disabled={uploading || slots.length >= WIKI_IMAGE_LIMITS.gallery} onClick={() => input.current?.click()}>
          {uploading ? g.uploading : g.add}
        </Button>
        <input ref={input} type="file" accept="image/*" multiple className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(event) => void add(event.target.files)} />
      </div>
      {slots.length > 0 && (
        <ul className="realm-surface realm-list-rule realm-picture-rows">
          {slots.map((slot, index) => {
            const name = (slot.kind === 'image' && slot.image.alt) || formatMessage(g.number, { index: index + 1 });
            const edit = slot.kind === 'image' ? () => setOpen(index) : undefined;
            return (
              <PictureRow
                key={slot.kind === 'image' ? slot.image.path : slot.id}
                picture={<EntryPicture image={slot.kind === 'image' ? slot.image : null} sign={slot.kind === 'image' ? 'image' : 'eye-off'} large />}
                name={name}
                detail={slot.kind === 'veil' ? secretView.veilLabel : slot.secret ? secretView.title(slot.secret.audience) : t.secrets.everyone}
                onOpen={edit}
                end={
                  <ActionMenu
                    label={formatMessage(g.actions, { name })}
                    items={[
                      ...(edit ? [{ id: 'edit', label: g.change, icon: 'pencil' as const, onSelect: edit }] : []),
                      { id: 'up', label: g.moveUp, icon: 'arrow-up', disabled: index === 0, onSelect: () => move(index, -1) },
                      { id: 'down', label: g.moveDown, icon: 'arrow-down', disabled: index === slots.length - 1, onSelect: () => move(index, 1) },
                      { id: 'remove', label: g.remove, icon: 'trash', tone: 'danger', separated: true, onSelect: () => onChange(slots.filter((_, at) => at !== index)) },
                    ]}
                  />
                }
              />
            );
          })}
        </ul>
      )}
      <p className="text-2xs text-fg-secondary">{g.hint}</p>
      {open !== null && shown?.kind === 'image' && (
        <Dialog
          open
          keepsInput
          title={formatMessage(g.number, { index: open + 1 })}
          onClose={() => setOpen(null)}
          closeLabel={closeLabel}
          footer={
            <Button type="button" variant="primary" onClick={() => setOpen(null)}>
              {t.editor.done}
            </Button>
          }
        >
          <div className="space-y-5">
            <WikiImageView image={shown.image} t={g} className="max-h-64 w-full" />
            <TextField label={g.alt} hint={g.altHint} value={shown.image.alt ?? ''} maxLength={WIKI_IMAGE_LIMITS.alt} onChange={(alt) => replace(open, { ...shown, image: { ...shown.image, alt } })} />
            <SecretScope
              label={t.secrets.knownTo}
              audience={shown.secret?.audience}
              veil={shown.secret?.veil}
              hint={shown.secret?.hint}
              allowVeil
              options={secretView.options}
              t={t}
              onChange={(audience, veil, hint) => replace(open, audience ? { ...shown, secret: { fid: shown.secret?.fid ?? newId(), audience, veil, ...(hint ? { hint } : {}) } } : { kind: 'image', image: shown.image })}
            />
          </div>
        </Dialog>
      )}
    </section>
  );
}
