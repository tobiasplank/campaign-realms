/**
 * Text editor of a wiki entry (phase P3): TipTap (MIT) with Markdown
 * shortcuts (`#` headings, `**bold**`, `-` lists, `>` quotes) and wiki links:
 * `[[Name]]` links the entry with that title, the toolbar links the
 * selection to any entry. The document is kept as JSON and checked with
 * `parseWikiDoc` before it is stored.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { InputRule, Mark, mergeAttributes } from '@tiptap/core';
import { Placeholder } from '@tiptap/extensions';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import StarterKit from '@tiptap/starter-kit';
import Button from '../base/Button';
import Icon, { type IconName } from '../base/Icon';
import SearchField from '../base/SearchField';
import TextField from '../base/TextField';
import type { TranslationDictionary } from '../../i18n/en';
import { parseWikiDoc, safeHref, type WikiDoc } from '../../lib/wiki/doc';
import type { WikiItem } from '../../lib/wiki/graph';

type Labels = TranslationDictionary['codex']['toolbar'];

export interface WikiTextEditorProps {
  initial: WikiDoc;
  onChange: (doc: WikiDoc) => void;
  /** Entries a wiki link may point to */
  entries: readonly WikiItem[];
  labels: Labels;
  clearLabel: string;
  placeholder: string;
}

interface WikiLinkOptions {
  /** Entry id for a typed `[[Name]]`, or null */
  resolve: (name: string) => string | null;
}

/** A link to another entry, stored as `{ type: 'wikiLink', attrs: { id } }` */
const WikiLink = Mark.create<WikiLinkOptions>({
  name: 'wikiLink',
  inclusive: false,
  addOptions() {
    return { resolve: () => null };
  },
  addAttributes() {
    return {
      id: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-wiki-id'),
        renderHTML: (attributes) => ({ 'data-wiki-id': attributes.id }),
      },
    };
  },
  parseHTML() {
    return [{ tag: 'span[data-wiki-id]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { class: 'realm-wiki-link' }), 0];
  },
  addInputRules() {
    return [
      new InputRule({
        find: /\[\[([^[\]]{1,200})\]\]$/,
        handler: ({ state, range, match }) => {
          const name = match[1].trim();
          const id = this.options.resolve(name);
          if (!id) return null;
          state.tr.replaceWith(range.from, range.to, state.schema.text(name, [this.type.create({ id })]));
        },
      }),
    ];
  },
});

const HEADINGS = [1, 2, 3, 4, 5, 6] as const;

function Toolbar({ editor, labels, onWikiLink, onLink }: { editor: Editor; labels: Labels; onWikiLink: () => void; onLink: () => void }) {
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
      link: current.isActive('link') || current.isActive('wikiLink'),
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
      <span className="mx-1 h-5 w-px bg-line" aria-hidden="true" />
      {button('book-open', labels.wikiLink, false, onWikiLink)}
      {button('link', labels.link, false, onLink)}
      {state.link && button('link-off', labels.unlink, false, () => editor.chain().focus().extendMarkRange('link').unsetLink().extendMarkRange('wikiLink').unsetMark('wikiLink').run())}
    </div>
  );
}

export default function WikiTextEditor({ initial, onChange, entries, labels, clearLabel, placeholder }: WikiTextEditorProps) {
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const changeRef = useRef(onChange);
  changeRef.current = onChange;
  const [picker, setPicker] = useState<'wiki' | 'link' | null>(null);

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [...HEADINGS] },
        code: false,
        codeBlock: false,
        link: { openOnClick: false, autolink: true, protocols: ['http', 'https', 'mailto'], isAllowedUri: (url) => safeHref(url) !== null },
      }),
      WikiLink.configure({
        resolve: (name) => {
          const wanted = name.toLowerCase();
          const match = entriesRef.current.find((entry) => entry.payload.title.toLowerCase() === wanted || (entry.payload.aliases ?? []).some((alias) => alias.toLowerCase() === wanted));
          return match?.id ?? null;
        },
      }),
      Placeholder.configure({ placeholder }),
    ],
    content: initial,
    onUpdate: ({ editor: current }) => {
      const doc = parseWikiDoc(current.getJSON());
      if (doc) changeRef.current(doc);
    },
  });

  if (!editor) return <div className="realm-wiki-editor min-h-64 rounded-lg border border-line bg-surface-sunken" />;

  return (
    <div className="space-y-2">
      <div className="rounded-lg border border-line bg-surface-sunken">
        <div className="border-b border-line-subtle px-2 py-1.5">
          <Toolbar editor={editor} labels={labels} onWikiLink={() => setPicker('wiki')} onLink={() => setPicker('link')} />
        </div>
        <BubbleMenu editor={editor} shouldShow={({ editor: current, from, to }) => from !== to && current.isFocused}>
          <div className="rounded-lg border border-line bg-surface px-2 py-1 shadow-lg">
            <Toolbar editor={editor} labels={labels} onWikiLink={() => setPicker('wiki')} onLink={() => setPicker('link')} />
          </div>
        </BubbleMenu>
        <EditorContent editor={editor} className="realm-wiki-editor realm-wiki-text" />
      </div>
      <p className="text-2xs text-fg-muted">{labels.shortcuts}</p>
      {picker === 'wiki' && <WikiLinkPicker editor={editor} entries={entries} labels={labels} clearLabel={clearLabel} onClose={() => setPicker(null)} />}
      {picker === 'link' && <LinkInput editor={editor} labels={labels} onClose={() => setPicker(null)} />}
    </div>
  );
}

/** Links the selection (or inserts the title) to a chosen entry */
function WikiLinkPicker({ editor, entries, labels, clearLabel, onClose }: { editor: Editor; entries: readonly WikiItem[]; labels: Labels; clearLabel: string; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const results = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return entries.filter((entry) => !needle || entry.payload.title.toLowerCase().includes(needle) || (entry.payload.aliases ?? []).some((alias) => alias.toLowerCase().includes(needle))).slice(0, 12);
  }, [entries, query]);
  const apply = (entry: WikiItem) => {
    const { from, to } = editor.state.selection;
    const chain = editor.chain().focus();
    if (from === to) {
      chain.insertContent({ type: 'text', text: entry.payload.title, marks: [{ type: 'wikiLink', attrs: { id: entry.id } }] }).run();
    } else {
      chain.setMark('wikiLink', { id: entry.id }).run();
    }
    onClose();
  };
  return (
    <div className="space-y-2 rounded-lg border border-line-accent bg-surface p-3">
      <div className="flex items-end gap-2">
        <SearchField className="flex-1" label={labels.wikiLinkPick} value={query} onChange={setQuery} clearLabel={clearLabel} />
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          {labels.cancel}
        </Button>
      </div>
      {results.length === 0 ? (
        <p className="text-xs text-fg-muted">{labels.noEntries}</p>
      ) : (
        <ul className="grid gap-1 sm:grid-cols-2">
          {results.map((entry) => (
            <li key={entry.id}>
              <button type="button" className="w-full truncate rounded-md border border-line-subtle bg-surface-sunken px-3 py-1.5 text-left text-sm text-fg hover:bg-surface-hover" onClick={() => apply(entry)}>
                {entry.payload.title}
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
  useEffect(() => {
    // Nothing to link without a selection or an existing link
    if (editor.state.selection.empty && !editor.isActive('link')) onClose();
  }, [editor, onClose]);
  const apply = () => {
    if (!href) return;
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
