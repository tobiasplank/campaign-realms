/**
 * Text editor of a planning entry (phase P): TipTap (MIT) with Markdown
 * shortcuts, like the wiki editor, plus stable section ids and section
 * links. Every heading gets an 8-character id when it is created; it stays
 * when the heading is renamed, so links `plan:<entry>#<section>` keep
 * working. The document is checked with `parsePlanDoc` before it is stored.
 */
import { useCallback, useMemo, useRef, useState } from 'react';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCaret from '@tiptap/extension-collaboration-caret';
import type * as Y from 'yjs';
import type { Awareness } from 'y-protocols/awareness';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import Button from '../base/Button';
import Icon, { type IconName } from '../base/Icon';
import SearchField from '../base/SearchField';
import TableTools, { insertTable, type TableLabels } from '../base/TableTools';
import TextField from '../base/TextField';
import type { TranslationDictionary } from '../../i18n/en';
import { safeHref } from '../../lib/wiki/doc';
import { parsePlanDoc, planHeadings, type PlanDoc } from '../../lib/planning/doc';
import { HEADINGS, LIVE_FIELD, othersWrote, planExtensions, seedDoc } from '../../lib/planning/liveText';
import { sharedField } from '../../lib/ui/unsavedText';
import type { OpenPlanEntry } from '../../lib/planning/store';
import type { LiveStart } from './usePlanLive';
import '../../styles/writing.css';
import styles from '../../styles/collab.late.css?url';

export { styles };

type Labels = TranslationDictionary['planning']['editor'];

/** TipTap's JSON keeps `id: null` on headings and `heading: null` on links; the parser wants them absent */
function cleanJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(cleanJson);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== null).map(([key, item]) => [key, cleanJson(item)]));
}

/** Shared document of a live session (phase R); without it the editor works alone */
export interface PlanTextLive {
  doc: Y.Doc;
  awareness: Awareness;
  /** Decided ('synced' or 'seed') before the editor is shown */
  start: Exclude<LiveStart, 'pending'>;
  /** Name and color slot at this editor's caret */
  user: { name: string; slot: number };
}

/** Caret of another editor: name label and color slot (--realm-collab-<slot>) */
function renderCaret(user: Record<string, unknown>): HTMLElement {
  const slot = typeof user.slot === 'number' && user.slot >= 1 && user.slot <= 6 ? Math.floor(user.slot) : 1;
  const caret = document.createElement('span');
  caret.classList.add('realm-collab-caret', `realm-collab-slot-${slot}`);
  const label = document.createElement('span');
  label.classList.add('realm-collab-caret__label');
  // Drawn by the stylesheet: as text it would be copied with what stands around it
  label.dataset.name = typeof user.name === 'string' ? user.name.slice(0, 60) : '';
  caret.append(label);
  return caret;
}

function renderSelection(user: Record<string, unknown>) {
  const slot = typeof user.slot === 'number' && user.slot >= 1 && user.slot <= 6 ? Math.floor(user.slot) : 1;
  return { class: `realm-collab-selection realm-collab-slot-${slot}` };
}

export interface PlanTextEditorProps {
  initial: PlanDoc;
  live?: PlanTextLive;
  onChange: (doc: PlanDoc) => void;
  /** Entries (and their sections) a link may point to */
  entries: readonly OpenPlanEntry[];
  /** The entry being edited: its own sections from the live text */
  selfId: string | null;
  labels: Labels;
  tableLabels: TableLabels;
  clearLabel: string;
  placeholder: string;
}

function Toolbar({ editor, labels, tableLabels, onPlanLink, onLink }: { editor: Editor; labels: Labels; tableLabels: TableLabels; onPlanLink: () => void; onLink: () => void }) {
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      block: HEADINGS.find((level) => current.isActive('heading', { level })) ?? 0,
      bold: current.isActive('bold'),
      italic: current.isActive('italic'),
      underline: current.isActive('underline'),
      strike: current.isActive('strike'),
      bulletList: current.isActive('bulletList'),
      orderedList: current.isActive('orderedList'),
      blockquote: current.isActive('blockquote'),
      table: current.isActive('table'),
      link: current.isActive('link') || current.isActive('planLink'),
    }),
  });
  const button = (icon: IconName, label: string, active: boolean, run: () => void) => (
    <button
      type="button"
      className={`inline-flex h-8 w-8 items-center justify-center rounded-md ${active ? 'bg-brand/15 text-accent' : 'text-fg-secondary hover:bg-surface-hover hover:text-fg'}`}
      aria-label={label}
      aria-pressed={active}
      title={label}
      onMouseDown={(event) => event.preventDefault()}
      onClick={run}
    >
      <Icon name={icon} />
    </button>
  );
  return (
    <div className="flex flex-wrap items-center gap-1" role="toolbar" aria-label={labels.label}>
      <select
        className="realm-input realm-select realm-wiki-block-select"
        aria-label={labels.blockType}
        value={state.block}
        onChange={(event) => {
          const level = Number(event.target.value);
          const chain = editor.chain().focus();
          if (level === 0) chain.setParagraph().run();
          else chain.setHeading({ level: level as (typeof HEADINGS)[number] }).run();
        }}
      >
        <option value={0}>{labels.paragraph}</option>
        {HEADINGS.map((level) => (
          <option key={level} value={level}>
            {labels.heading.replace('{level}', String(level))}
          </option>
        ))}
      </select>
      {button('bold', labels.bold, state.bold, () => editor.chain().focus().toggleBold().run())}
      {button('italic', labels.italic, state.italic, () => editor.chain().focus().toggleItalic().run())}
      {button('underline', labels.underline, state.underline, () => editor.chain().focus().toggleUnderline().run())}
      {button('strikethrough', labels.strike, state.strike, () => editor.chain().focus().toggleStrike().run())}
      <span className="mx-1 h-5 w-px bg-line" aria-hidden="true" />
      {button('list', labels.bulletList, state.bulletList, () => editor.chain().focus().toggleBulletList().run())}
      {button('list-ordered', labels.orderedList, state.orderedList, () => editor.chain().focus().toggleOrderedList().run())}
      {button('quote', labels.quote, state.blockquote, () => editor.chain().focus().toggleBlockquote().run())}
      {!state.table && button('table', tableLabels.insert, false, () => insertTable(editor))}
      <span className="mx-1 h-5 w-px bg-line" aria-hidden="true" />
      {button('network', labels.planLink, false, onPlanLink)}
      {button('link', labels.link, false, onLink)}
      {state.link && button('link-off', labels.unlink, false, () => editor.chain().focus().extendMarkRange('link').unsetLink().extendMarkRange('planLink').unsetMark('planLink').run())}
    </div>
  );
}

export default function PlanTextEditor({ initial, live, onChange, entries, selfId, labels, tableLabels, clearLabel, placeholder }: PlanTextEditorProps) {
  const changeRef = useRef(onChange);
  changeRef.current = onChange;
  const [picker, setPicker] = useState<'plan' | 'link' | null>(null);
  const [doc, setDoc] = useState(initial);
  // The shared document is filled once, before the editor binds to it
  useState(() => {
    if (live?.start === 'seed') seedDoc(live.doc, initial);
    return true;
  });

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      ...planExtensions(placeholder, Boolean(live)),
      ...(live
        ? [
            Collaboration.configure({ document: live.doc, field: LIVE_FIELD }),
            CollaborationCaret.configure({ provider: { awareness: live.awareness }, user: live.user, render: renderCaret, selectionRender: renderSelection }),
          ]
        : []),
    ],
    ...(live ? {} : { content: initial }),
    onUpdate: ({ editor: current }) => {
      const parsed = parsePlanDoc(cleanJson(current.getJSON()));
      if (parsed) {
        setDoc(parsed);
        changeRef.current(parsed);
      }
    },
  });

  const shared = live?.doc;
  const area = useCallback(
    (element: HTMLDivElement | null) => {
      if (element && shared) sharedField(element, () => othersWrote(shared));
    },
    [shared],
  );

  if (!editor) return <div className="realm-wiki-editor min-h-64 rounded-lg border border-line bg-surface-sunken" />;

  return (
    <div className="space-y-2">
      <div ref={area} className="rounded-lg border border-line bg-surface-sunken">
        <div className="space-y-1.5 border-b border-line-subtle px-2 py-1.5">
          <Toolbar editor={editor} labels={labels} tableLabels={tableLabels} onPlanLink={() => setPicker('plan')} onLink={() => setPicker('link')} />
          <TableTools editor={editor} labels={tableLabels} />
        </div>
        <EditorContent editor={editor} className="realm-wiki-editor realm-wiki-text" />
      </div>
      <p className="text-2xs text-fg-muted">{labels.shortcuts}</p>
      {picker === 'plan' && <PlanLinkPicker editor={editor} entries={entries} selfId={selfId} selfDoc={doc} labels={labels} clearLabel={clearLabel} onClose={() => setPicker(null)} />}
      {picker === 'link' && <LinkInput editor={editor} labels={labels} onClose={() => setPicker(null)} />}
    </div>
  );
}

/** Links the selection (or inserts the title) to an entry or one of its sections */
function PlanLinkPicker(props: { editor: Editor; entries: readonly OpenPlanEntry[]; selfId: string | null; selfDoc: PlanDoc; labels: Labels; clearLabel: string; onClose: () => void }) {
  const { editor, labels } = props;
  const [query, setQuery] = useState('');
  const options = useMemo(() => {
    const result: { key: string; entry: string; heading: string | null; label: string; title: string; depth: number }[] = [];
    const add = (entryId: string, title: string, doc: PlanDoc) => {
      result.push({ key: entryId, entry: entryId, heading: null, label: title, title, depth: 0 });
      for (const heading of planHeadings(doc)) result.push({ key: `${entryId}#${heading.id}`, entry: entryId, heading: heading.id, label: heading.text, title: `${title}: ${heading.text}`, depth: 1 });
    };
    if (props.selfId) add(props.selfId, labels.thisEntry, props.selfDoc);
    for (const entry of props.entries) if (entry.id !== props.selfId) add(entry.id, entry.payload.title, entry.payload.doc);
    const needle = query.trim().toLowerCase();
    return needle ? result.filter((option) => option.title.toLowerCase().includes(needle)) : result;
  }, [props.entries, props.selfId, props.selfDoc, query, labels.thisEntry]);

  const apply = (option: { entry: string; heading: string | null; label: string }) => {
    const { from, to } = editor.state.selection;
    const attrs = { entry: option.entry, heading: option.heading };
    const chain = editor.chain().focus();
    if (from === to) chain.insertContent({ type: 'text', text: option.label, marks: [{ type: 'planLink', attrs }] }).run();
    else chain.setMark('planLink', attrs).run();
    props.onClose();
  };

  return (
    <div className="space-y-2 rounded-lg border border-line-accent bg-surface p-3">
      <div className="flex items-end gap-2">
        <SearchField className="flex-1" label={labels.planLinkPick} value={query} onChange={setQuery} clearLabel={props.clearLabel} />
        <Button type="button" variant="ghost" size="sm" onClick={props.onClose}>
          {labels.cancel}
        </Button>
      </div>
      {options.length === 0 ? (
        <p className="text-xs text-fg-muted">{labels.noTargets}</p>
      ) : (
        <ul className="max-h-64 space-y-0.5 overflow-y-auto">
          {options.map((option) => (
            <li key={option.key}>
              <button
                type="button"
                className={`w-full truncate rounded-md px-2 py-1 text-left text-sm hover:bg-surface-hover ${option.depth === 0 ? 'font-medium text-fg' : 'text-fg-secondary'}`}
                style={{ paddingLeft: `${0.5 + option.depth * 1.25}rem` }}
                onClick={() => apply(option)}
              >
                {option.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Sets a web link on the selection */
function LinkInput({ editor, labels, onClose }: { editor: Editor; labels: Labels; onClose: () => void }) {
  const [url, setUrl] = useState(() => (editor.getAttributes('link').href as string | undefined) ?? 'https://');
  const href = safeHref(url.trim());
  const apply = () => {
    if (!href || (editor.state.selection.empty && !editor.isActive('link'))) return onClose();
    editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
    onClose();
  };
  return (
    <form
      className="flex flex-wrap items-end gap-2 rounded-lg border border-line-accent bg-surface p-3"
      onSubmit={(event) => {
        event.preventDefault();
        apply();
      }}
    >
      <TextField className="min-w-64 flex-1" label={labels.linkUrl} value={url} onChange={setUrl} maxLength={2000} />
      <Button type="submit" variant="primary" size="sm" disabled={!href}>
        {labels.linkApply}
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={onClose}>
        {labels.cancel}
      </Button>
    </form>
  );
}
