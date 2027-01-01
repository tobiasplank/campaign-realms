/**
 * Campaign notes (plan section 7.4): title and text are end-to-end
 * encrypted; DM notes with the DM key, party notes with the campaign key.
 * Texts are stored in the user's language; other languages of a note are
 * kept when it is edited.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import ChoiceRows from '../base/ChoiceRows';
import ConfirmButton from '../base/ConfirmButton';
import EmptyArt from '../base/EmptyArt';
import RulesText from '../base/RulesText';
import ModuleNew from '../base/ModuleNew';
import TextField from '../base/TextField';
import type { ContentWorkspace } from './workspace';
import { formatMessage } from '../../lib/ui/format';
import { localize } from '../../lib/srd/content';
import { uuidV7 } from '../../lib/crypto/campaignContent';
import { ContentRequestError, saveCampaignContent } from '../../lib/campaignContent/client';
import { LIBRARY_CONTENT } from '../../lib/campaignContent/kinds';
import type { NotePayload } from '../../lib/campaignContent/payload';
import { forgetContent } from '../../lib/campaignContent/resolve';
import { deleteLibraryContent, saveWithRetry, type OpenNote } from '../../lib/campaignContent/library';
import { showFailure } from '../../lib/ui/toast';
import FormerNote from '../campaign/former/FormerNote';
import '../../i18n/parts/library';
import '../../styles/campaign.css';
import '../../styles/library.css';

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

export default function NotesTab({ workspace, wanted }: { workspace: ContentWorkspace; /** The note a link asks for */ wanted: string | null }) {
  const { dictionary, locale, library } = workspace;
  const t = dictionary.contentManager.notes;
  const shared = dictionary.contentManager;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [titleError, setTitleError] = useState(false);
  const dates = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }), [locale]);
  const notes = useMemo(() => [...library.notes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), [library.notes]);
  // Once: the page starts at the note, afterwards it stays where the reader is
  const asked = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    asked.current?.scrollIntoView({ block: 'start' });
    asked.current?.focus({ preventScroll: true });
  }, []);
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
      await deleteLibraryContent(
        workspace.campaignId,
        [note.id],
        () => workspace.changeManifest((manifest) => forgetContent(manifest, note.id)),
        (id) => workspace.setLibrary((current) => ({ ...current, notes: current.notes.filter((row) => row.id !== id) })),
      );
    } catch (err) {
      console.error('[content] Deleting a note failed:', err);
      showFailure(err, shared.actionFailed, err instanceof ContentRequestError && err.status === 403);
    } finally {
      setBusy(null);
    }
  };

  const add = (
    <Button variant="primary" className="w-full" onClick={() => edit(null)}>
      {t.add}
    </Button>
  );

  if (draft) {
    return (
      <form
        className="max-w-3xl space-y-5"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <h2 className="font-serif text-2xl font-medium">{draft.note ? t.editHeading : t.add}</h2>
        {error && <Alert tone="danger">{error}</Alert>}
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
        <ChoiceRows<NoteVisibility>
          label={t.visibility}
          value={draft.visibility}
          onChange={(visibility) => setDraft({ ...draft, visibility })}
          options={(['gm', 'party'] as const).map((value) => ({ value, label: shared.visibility[value], detail: t.visibilityHints[value] }))}
        />
        <div className="flex flex-col items-center gap-1 sm:flex-row sm:gap-4">
          <Button type="submit" variant="primary" className="max-sm:w-full max-sm:max-w-80" busy={busy === 'save'} disabled={busy !== null}>
            {t.save}
          </Button>
          <Button disabled={busy !== null} onClick={() => setDraft(null)}>
            {t.cancel}
          </Button>
        </div>
      </form>
    );
  }

  if (notes.length === 0) {
    return (
      <EmptyArt size="stage" art="empty-journal" title={t.empty} action={add}>
        {t.intro}
      </EmptyArt>
    );
  }

  return (
    <div className="max-w-3xl space-y-5">
      <p className="text-sm text-fg-secondary">{t.intro}</p>
      <div className="max-lg:hidden">{add}</div>
      {error && <Alert tone="danger">{error}</Alert>}
      <ul className="space-y-4">
        {notes.map((note) => (
          <li key={note.id} className="realm-surface space-y-2 px-4 py-3">
            <div>
              <h2 className="font-serif text-xl font-medium" {...(note.id === wanted ? { ref: asked, tabIndex: -1 } : {})}>{text(note.payload.name)}</h2>
              <p className="text-2xs text-fg-secondary">{formatMessage(t.line, { readers: shared.visibility[note.visibility], date: dates.format(new Date(note.updatedAt)) })}</p>
            </div>
            <FormerNote rows={[note.handle]} isDm />
            {text(note.payload.body) && <RulesText text={text(note.payload.body)} />}
            <div className="flex flex-wrap items-center gap-x-4">
              <Button size="sm" icon="pencil" disabled={busy !== null} onClick={() => edit(note)}>
                {t.edit}
              </Button>
              <ConfirmButton variant="danger" icon="trash" confirmLabel={t.deleteConfirm} busy={busy === note.id} disabled={busy !== null} onConfirm={() => remove(note)}>
                {t.delete}
              </ConfirmButton>
            </div>
          </li>
        ))}
      </ul>
      <ModuleNew>{add}</ModuleNew>
    </div>
  );
}
