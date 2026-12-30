/**
 * Gallery of an entry in the editor (phase P4): add images (scaled and
 * encrypted in the browser), describe, reorder and remove them, and choose
 * who sees each one. Removed files are deleted when the entry is saved.
 */
import { useRef, useState } from 'react';
import Button from '../base/Button';
import TextField from '../base/TextField';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import type { WikiGallerySlot } from '../../lib/wiki/entry';
import { uploadWikiImage } from '../../lib/wiki/imageUpload';
import { WikiImageError, WIKI_IMAGE_LIMITS } from '../../lib/wiki/images';
import Veil from './Veil';
import { WikiImageView } from './WikiGallery';
import SecretScope from './SecretScope';
import type { AudienceOptions } from './AudiencePicker';
import type { CodexLabels } from './shared';
import '../../styles/writing.css';

interface GalleryEditorProps {
  campaignId: string;
  slots: WikiGallerySlot[];
  onChange: (slots: WikiGallerySlot[]) => void;
  options: AudienceOptions;
  newId: () => string;
  t: CodexLabels;
  veilLabel: string;
}

export default function GalleryEditor({ campaignId, slots, onChange, options, newId, t, veilLabel }: GalleryEditorProps) {
  const g = t.gallery;
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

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

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-serif text-lg font-semibold text-heading">{g.title}</h3>
        <Button type="button" variant="secondary" size="sm" icon="upload" busy={uploading} disabled={uploading || slots.length >= WIKI_IMAGE_LIMITS.gallery} onClick={() => input.current?.click()}>
          {uploading ? g.uploading : g.add}
        </Button>
        <input ref={input} type="file" accept="image/*" multiple className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(event) => void add(event.target.files)} />
      </div>
      <p className="text-2xs text-fg-muted">{g.hint}</p>
      {slots.length > 0 && (
        <ul className="grid gap-3 md:grid-cols-2">
          {slots.map((slot, index) => (
            <li key={slot.kind === 'image' ? slot.image.path : slot.id} className="space-y-3 rounded-lg border border-line-subtle bg-surface p-3">
              <div className="overflow-hidden rounded-md border border-line-subtle">
                {slot.kind === 'image' ? <WikiImageView image={slot.image} t={g} className="h-40 w-full" /> : <Veil size={3} block label={veilLabel} />}
              </div>
              {slot.kind === 'image' && (
                <>
                  <TextField
                    label={g.alt}
                    hint={g.altHint}
                    value={slot.image.alt ?? ''}
                    maxLength={WIKI_IMAGE_LIMITS.alt}
                    onChange={(alt) => replace(index, { ...slot, image: { ...slot.image, alt } })}
                  />
                  <SecretScope
                    label={t.secrets.knownTo}
                    audience={slot.secret?.audience}
                    veil={slot.secret?.veil}
                    hint={slot.secret?.hint}
                    allowVeil
                    options={options}
                    t={t}
                    onChange={(audience, veil, hint) =>
                      replace(index, audience ? { ...slot, secret: { fid: slot.secret?.fid ?? newId(), audience, veil, ...(hint ? { hint } : {}) } } : { kind: 'image', image: slot.image })
                    }
                  />
                </>
              )}
              <div className="flex flex-wrap gap-1">
                <Button type="button" variant="ghost" size="sm" icon="arrow-left" aria-label={g.moveLeft} disabled={index === 0} onClick={() => move(index, -1)} />
                <Button type="button" variant="ghost" size="sm" icon="arrow-right" aria-label={g.moveRight} disabled={index === slots.length - 1} onClick={() => move(index, 1)} />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  icon="trash"
                  aria-label={formatMessage(g.remove, { index: index + 1 })}
                  onClick={() => onChange(slots.filter((_, at) => at !== index))}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
