/**
 * "New NPC" (plan 20261229_plan_npc_like_characters.md, phase 3): picture,
 * name and role, on wish from a commoner. Everything else is written on the
 * page of the NPC, which opens afterwards.
 */
import { useEffect, useRef, useState } from 'react';
import Button from '../../base/Button';
import ComboboxField from '../../base/ComboboxField';
import Dialog from '../../base/Dialog';
import Icon from '../../base/Icon';
import TextField from '../../base/TextField';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/npcs';
import '../../../i18n/parts/npcPage';
import type { CampaignKeys } from '../../../lib/campaign/keys';
import { npcPath } from '../../../lib/campaign/paths';
import { CharacterApiError } from '../../../lib/characters/client';
import type { Identity } from '../../../lib/crypto/identity';
import { CHARACTER_AVATAR_PRESET, compressImageToWebP } from '../../../lib/images/compressor';
import { createNpcFrom, loadNpcTemplates, type NpcTemplate } from '../../../lib/npcs/create';
import { queueToast, showToast } from '../../../lib/ui/toast';

const EMPTY = { name: '', role: '' };

export default function NpcCreateDialog({
  campaignId,
  campaignPublicId,
  keys,
  identity,
  lang,
  onClose,
  dictionary,
}: {
  campaignId: string;
  campaignPublicId: string;
  keys: CampaignKeys;
  identity: Identity;
  lang: string;
  onClose: () => void;
  dictionary: TranslationDictionary;
}) {
  const t = dictionary.npcs;
  const input = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState(EMPTY);
  const [picture, setPicture] = useState<{ blob: Blob; url: string } | null>(null);
  const [templates, setTemplates] = useState<NpcTemplate[]>([]);
  const [template, setTemplate] = useState<NpcTemplate | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    loadNpcTemplates(campaignId, keys, identity, lang)
      .then((found) => active && setTemplates(found))
      // Without them an NPC is created all the same
      .catch((err: unknown) => console.warn('[npcs] Loading commoners failed:', err instanceof Error ? err.name : 'unknown'));
    return () => {
      active = false;
    };
  }, [campaignId, keys, identity, lang]);
  useEffect(() => () => void (picture && URL.revokeObjectURL(picture.url)), [picture]);

  const choose = async (file: File) => {
    try {
      const { blob } = await compressImageToWebP(file, CHARACTER_AVATAR_PRESET);
      setPicture({ blob, url: URL.createObjectURL(blob) });
    } catch (err) {
      console.error('[npcs] Reading the picture failed:', err instanceof Error ? err.name : 'unknown');
      showToast(t.pictureUnreadable, 'danger');
    }
  };

  /** What was typed stays; only what the last commoner brought is replaced */
  const pick = (next: NpcTemplate | null) => {
    const before = template ?? EMPTY;
    const after = next ?? EMPTY;
    setTyped((now) => ({ name: !now.name.trim() || now.name === before.name ? after.name : now.name, role: !now.role.trim() || now.role === before.role ? after.role : now.role }));
    setTemplate(next);
  };

  const create = async () => {
    setBusy(true);
    try {
      const { publicId, values } = await createNpcFrom({ ...typed, picture: picture?.blob ?? null, template }, campaignId, keys, identity);
      queueToast(values ? t.created : t.createdWithoutValues, values ? 'success' : 'warning');
      window.location.assign(npcPath(campaignPublicId, publicId));
    } catch (err) {
      console.error('[npcs] Creating failed:', err instanceof Error ? err.name : 'unknown');
      // Full storage and the like: the server says why in the page's language
      showToast(err instanceof CharacterApiError && err.status !== 500 && err.status !== 422 ? err.message : t.failedAction, 'danger');
      setBusy(false);
    }
  };

  const pictureLabel = picture ? dictionary.npcPage.picture : dictionary.npcPage.pictureAdd;
  return (
    <Dialog open unsaved={picture !== null || template !== null} title={t.createTitle} description={t.createIntro} onClose={() => !busy && onClose()} closeLabel={dictionary.ui.close}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy && typed.name.trim()) void create();
        }}
      >
        <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
          <button
            type="button"
            className="realm-painted-picture grid h-28 w-28 shrink-0 place-items-center overflow-hidden bg-surface-sunken text-fg-secondary hover:bg-surface-hover"
            aria-label={pictureLabel}
            title={pictureLabel}
            disabled={busy}
            onClick={() => input.current?.click()}
          >
            {picture ? (
              <img src={picture.url} alt="" className="h-full w-full object-cover" />
            ) : (
              <span className="flex flex-col items-center gap-1 px-2 text-center text-2xs">
                <Icon name="image" className="text-2xl" />
                {dictionary.npcPage.pictureAdd}
              </span>
            )}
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
              if (file) void choose(file);
            }}
          />
          <div className="w-full min-w-0 flex-1 space-y-4">
            <TextField label={t.name} value={typed.name} onChange={(name) => setTyped((now) => ({ ...now, name }))} required maxLength={80} />
            <TextField label={t.role} value={typed.role} onChange={(role) => setTyped((now) => ({ ...now, role }))} hint={t.roleHint} maxLength={80} />
          </div>
        </div>
        {templates.length > 0 && (
          <ComboboxField
            single
            label={t.template}
            hint={t.templateHint}
            options={templates.map((entry) => ({ value: entry.id, label: entry.role ? `${entry.name} (${entry.role})` : entry.name }))}
            value={template ? [template.id] : []}
            onChange={([id]) => pick(templates.find((entry) => entry.id === id) ?? null)}
            searchLabel={t.templateSearch}
            clearLabel={t.noTemplate}
            noMatches={t.templateNoMatches}
          />
        )}
        <div className="flex flex-col items-center gap-1 pt-1">
          <Button type="submit" variant="primary" className="w-full max-w-80" busy={busy} disabled={!typed.name.trim()}>
            {t.save}
          </Button>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t.cancel}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
