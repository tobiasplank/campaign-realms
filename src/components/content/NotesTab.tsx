/**
 * Campaign notes (plan section 7.4): title and text are end-to-end
 * encrypted; DM notes with the DM key, party notes with the campaign key.
 * Texts are stored in the user's language; other languages of a note are
 * kept when it is edited.
 */
import { useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import ConfirmButton from '../base/ConfirmButton';
import RulesText from '../base/RulesText';
import SegmentedControl from '../base/SegmentedControl';
import Tag from '../base/Tag';
import TextField from '../base/TextField';
import type { ContentWorkspace } from './workspace';
import { formatMessage } from '../../lib/ui/format';
import { localize } from '../../lib/srd/content';
import { uuidV7 } from '../../lib/crypto/campaignContent';
import { deleteCampaignContent, saveCampaignContent } from '../../lib/campaignContent/client';
import { LIBRARY_CONTENT } from '../../lib/campaignContent/kinds';
import type { NotePayload } from '../../lib/campaignContent/payload';
import { forgetContent } from '../../lib/campaignContent/resolve';
import { saveWithRetry, type OpenNote } from '../../lib/campaignContent/library';
import '../../i18n/parts/library';

type NoteVisibility = 'gm' | 'party';

interface Draft {
  /** null for a new note */
  note: OpenNote | null;
  title: string;
  body: string;
  visibility: NoteVisibility;
}

const MAX_TITLE = 200;
const MAX_BODY = 100_000;

export default function NotesTab({ workspace }: { workspace: ContentWorkspace }) {
  const { dictionary, locale, library } = workspace;
  const t = dictionary.contentManager.notes;
  const shared = dictionary.contentManager;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [titleError, setTitleError] = useState(false);
  const dates = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }), [locale]);
  const notes = useMemo(() => [...library.notes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), [library.notes]);
  const text = (value: NotePayload['name']) => localize(value, locale, ['en']);

  const edit = (note: OpenNote | null) => {
    setError(null);
    setTitleError(false);
    setDraft(
      note
        ? { note, title: text(note.payload.name), body: text(note.payload.body), visibility: note.visibility === 'party' ? 'party' : 'gm' }
        : { note: null, title: '', body: '', visibility: 'gm' },
    );
  };

  const save = async () => {
    if (!draft) return;
    if (!draft.title.trim()) {
      setTitleError(true);
      return;
    }
    setBusy('save');
    setError(null);
    try {
      const previous = draft.note;
      const payload: NotePayload = {
        v: 1,
        lineageId: previous?.payload.lineageId ?? uuidV7(),
        name: { ...previous?.payload.name, [locale]: draft.title.trim() },
        body: { ...previous?.payload.body, [locale]: draft.body },
      };
      const handle = await saveWithRetry(() =>
        saveCampaignContent(
          LIBRARY_CONTENT,
          {
            campaignId: workspace.campaignId,
            kind: 'note',
            visibility: draft.visibility,
            payload,
            ...(previous ? { previous: previous.handle, rekey: previous.rekeyRequired } : {}),
          },
          workspace.keys,
          workspace.identity,
        ),
      );
      const saved: OpenNote = { id: handle.id, visibility: draft.visibility, payload, handle, updatedAt: new Date().toISOString(), rekeyRequired: false };
      workspace.setLibrary((current) => ({ ...current, notes: [saved, ...current.notes.filter((note) => note.id !== saved.id)] }));
      setDraft(null);
    } catch (err) {
      console.error('[content] Saving a note failed:', err);
      setError(shared.actionFailed);
    } finally {
      setBusy(null);
    }
  };

  const remove = async (note: OpenNote) => {
    setBusy(note.id);
    setError(null);
    try {
      await workspace.changeManifest((manifest) => forgetContent(manifest, note.id));
      await deleteCampaignContent(workspace.campaignId, note.id);
      workspace.setLibrary((current) => ({ ...current, notes: current.notes.filter((row) => row.id !== note.id) }));
    } catch (err) {
      console.error('[content] Deleting a note failed:', err);
      setError(shared.actionFailed);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-fg-secondary">{t.intro}</p>
        {!draft && (
          <Button variant="primary" size="sm" icon="plus" onClick={() => edit(null)}>
            {t.add}
          </Button>
        )}
      </div>
      {error && <Alert tone="danger">{error}</Alert>}

      {draft && (
        <form
          className="space-y-4 rounded-xl border border-line-accent realm-surface p-4"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <TextField
            label={t.title}
            value={draft.title}
            maxLength={MAX_TITLE}
            required
            error={titleError ? t.titleRequired : null}
            onChange={(title) => {
              setTitleError(false);
              setDraft({ ...draft, title });
            }}
          />
          <TextField label={t.body} value={draft.body} rows={8} maxLength={MAX_BODY} hint={t.bodyHint} onChange={(body) => setDraft({ ...draft, body })} />
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-fg-secondary">{t.visibility}</span>
            <SegmentedControl<NoteVisibility>
              label={t.visibility}
              value={draft.visibility}
              onChange={(visibility) => setDraft({ ...draft, visibility })}
              options={(['gm', 'party'] as const).map((value) => ({ value, label: shared.visibility[value] }))}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary" size="sm" icon="save" busy={busy === 'save'} disabled={busy !== null}>
              {t.save}
            </Button>
            <Button type="button" variant="ghost" size="sm" disabled={busy !== null} onClick={() => setDraft(null)}>
              {t.cancel}
            </Button>
          </div>
        </form>
      )}

      {notes.length === 0 && !draft ? (
        <p className="rounded-xl border border-line-subtle realm-surface px-4 py-6 text-center text-sm text-fg-muted">{t.empty}</p>
      ) : (
        <ul className="space-y-3">
          {notes.map((note) => (
            <li key={note.id} className="space-y-2 rounded-xl border border-line realm-surface p-4">
              <div className="flex flex-wrap items-center gap-3">
                <h3 className="min-w-0 flex-1 font-serif text-base font-semibold text-heading">{text(note.payload.name)}</h3>
                <Tag variant={note.visibility === 'party' ? 'primary' : 'gold'}>{shared.visibility[note.visibility]}</Tag>
              </div>
              {text(note.payload.body) && <RulesText text={text(note.payload.body)} />}
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <span className="flex-1 text-2xs text-fg-faint">{formatMessage(t.updated, { date: dates.format(new Date(note.updatedAt)) })}</span>
                <Button variant="ghost" size="sm" icon="pencil" disabled={busy !== null} onClick={() => edit(note)}>
                  {t.edit}
                </Button>
                <ConfirmButton variant="danger" icon="trash" confirmLabel={t.deleteConfirm} busy={busy === note.id} disabled={busy !== null} onConfirm={() => remove(note)}>
                  {t.delete}
                </ConfirmButton>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
