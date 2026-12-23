/**
 * Text editor of a wiki entry (phase P3): TipTap (MIT) with Markdown
 * shortcuts (`#` headings, `**bold**`, `-` lists, `>` quotes) and wiki links:
 * `[[Name]]` links the entry with that title, the toolbar links the
 * selection to any entry. The document is kept as JSON and checked with
 * `parseWikiDoc` before it is stored.
 *
 * Phase P4: DM roles mark passages as secret for an audience (parties,
 * characters or DM only), hidden or behind a veil. Saving cuts them out into
 * fragments (lib/wiki/secrets.ts). Veils of passages the editor can't open
 * stay as placeholders.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { InputRule, Mark, mergeAttributes, Node } from '@tiptap/core';
import type { DOMOutputSpec } from '@tiptap/pm/model';
import { Placeholder } from '@tiptap/extensions';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import StarterKit from '@tiptap/starter-kit';
import Button from '../base/Button';
import Icon, { type IconName } from '../base/Icon';
import SearchField from '../base/SearchField';
import TableTools, { insertTable, type TableLabels } from '../base/TableTools';
import TextField from '../base/TextField';
import Toggle from '../base/Toggle';
import type { TranslationDictionary } from '../../i18n/en';
import { cleanVeilHint, parseWikiDoc, safeHref, VEIL_HINT_MAX, veilVariant, type WikiDoc, type WikiVeil } from '../../lib/wiki/doc';
import type { WikiItem } from '../../lib/wiki/graph';
import { tableExtensions } from '../../lib/wiki/tableEditing';
import AudiencePicker, { type AudienceOptions } from './AudiencePicker';
import '../../styles/writing.css';

type Labels = TranslationDictionary['codex']['toolbar'];
type CodexLabels = TranslationDictionary['codex'];

/** Secret passages (DM roles) */
export interface WikiSecretsConfig {
  options: AudienceOptions;
  /** Display name of an audience key */
  labelOf: (audience: string) => string;
  newId: () => string;
  t: Pick<CodexLabels, 'audience' | 'secrets'>;
}

export interface WikiTextEditorProps {
  initial: WikiDoc;
  onChange: (doc: WikiDoc) => void;
  /** Entries a wiki link may point to */
  entries: readonly WikiItem[];
  labels: Labels;
  tableLabels: TableLabels;
  clearLabel: string;
  placeholder: string;
  /** Present for editors who may mark secret passages */
  secrets?: WikiSecretsConfig;
  /** Accessible name of a veil */
  veilLabel: string;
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

interface SecretOptions {
  labelOf: (audience: string) => string;
}

/** A secret passage: `{ type: 'secret', attrs: { fid, audience, veil } }` */
const Secret = Mark.create<SecretOptions>({
  name: 'secret',
  inclusive: false,
  addOptions() {
    return { labelOf: (audience: string) => audience };
  },
  addAttributes() {
    return {
      fid: { default: null, rendered: false },
      audience: { default: 'gm', rendered: false },
      veil: { default: 'hidden', rendered: false },
      hint: { default: null, rendered: false },
    };
  },
  parseHTML() {
    return [];
  },
  renderHTML({ mark }) {
    const attrs = mark.attrs as { audience: string; veil: WikiVeil };
    return ['span', { class: 'realm-wiki-secret', 'data-veil': attrs.veil, title: this.options.labelOf(attrs.audience) }, 0];
  },
});

interface VeilOptions {
  label: string;
}

const veilAttributes = () => ({ id: { default: null, rendered: false }, size: { default: 1, rendered: false }, hint: { default: null, rendered: false } });

/** DOM of a veil placeholder; the same classes as the reader's veil */
function veilDom(tag: 'span' | 'div', attrs: Record<string, unknown>, label: string, shape: string): DOMOutputSpec {
  const hint = typeof attrs.hint === 'string' && attrs.hint ? attrs.hint : null;
  const className = `realm-veil realm-veil--v${veilVariant(typeof attrs.id === 'string' ? attrs.id : '')} ${shape} realm-veil--size-${attrs.size} ${hint ? 'realm-veil--text' : 'realm-veil--empty'}`;
  const attributes = { class: className, role: 'img', 'aria-label': hint ? `${label}: ${hint}` : label };
  return hint ? [tag, attributes, ['span', { class: 'realm-veil__mark' }, hint]] : [tag, attributes];
}

/** Placeholder of a passage the editor can't open */
const Veil = Node.create<VeilOptions>({
  name: 'veil',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addOptions() {
    return { label: '' };
  },
  addAttributes: veilAttributes,
  parseHTML() {
    return [];
  },
  renderHTML({ node }) {
    return veilDom('span', node.attrs, this.options.label, 'realm-veil--inline');
  },
});

const VeilBlock = Node.create<VeilOptions>({
  name: 'veilBlock',
  group: 'block',
  atom: true,
  selectable: true,
  addOptions() {
    return { label: '' };
  },
  addAttributes: veilAttributes,
  parseHTML() {
    return [];
  },
  renderHTML({ node }) {
    return veilDom('div', node.attrs, this.options.label, 'realm-veil--block');
  },
});

const HEADINGS = [1, 2, 3, 4, 5, 6] as const;

function Toolbar({ editor, labels, tableLabels, onWikiLink, onLink, onSecret }: { editor: Editor; labels: Labels; tableLabels: TableLabels; onWikiLink: () => void; onLink: () => void; onSecret?: () => void }) {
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
      link: current.isActive('link') || current.isActive('wikiLink'),
      secret: current.isActive('secret'),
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
      {button('book-open', labels.wikiLink, false, onWikiLink)}
      {button('link', labels.link, false, onLink)}
      {state.link && button('link-off', labels.unlink, false, () => editor.chain().focus().extendMarkRange('link').unsetLink().extendMarkRange('wikiLink').unsetMark('wikiLink').run())}
      {onSecret && (
        <>
          <span className="mx-1 h-5 w-px bg-line" aria-hidden="true" />
          {button('eye-off', labels.secret, state.secret, onSecret)}
        </>
      )}
    </div>
  );
}

export default function WikiTextEditor({ initial, onChange, entries, labels, tableLabels, clearLabel, placeholder, secrets, veilLabel }: WikiTextEditorProps) {
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const changeRef = useRef(onChange);
  changeRef.current = onChange;
  const labelRef = useRef(secrets?.labelOf ?? ((audience: string) => audience));
  labelRef.current = secrets?.labelOf ?? ((audience: string) => audience);
  const [picker, setPicker] = useState<'wiki' | 'link' | 'secret' | null>(null);

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [...HEADINGS] },
        code: false,
        codeBlock: false,
        link: { openOnClick: false, autolink: true, protocols: ['http', 'https', 'mailto'], isAllowedUri: (url) => safeHref(url) !== null },
      }),
      ...tableExtensions(),
      WikiLink.configure({
        resolve: (name) => {
          const wanted = name.toLowerCase();
          const match = entriesRef.current.find((entry) => entry.payload.title.toLowerCase() === wanted || (entry.payload.aliases ?? []).some((alias) => alias.toLowerCase() === wanted));
          return match?.id ?? null;
        },
      }),
      Placeholder.configure({ placeholder }),
      Secret.configure({ labelOf: (audience) => labelRef.current(audience) }),
      Veil.configure({ label: veilLabel }),
      VeilBlock.configure({ label: veilLabel }),
    ],
    content: initial,
    onUpdate: ({ editor: current }) => {
      const doc = parseWikiDoc(current.getJSON(), { secrets: true });
      if (doc) changeRef.current(doc);
    },
  });
  const onSecret = secrets ? () => setPicker('secret') : undefined;

  if (!editor) return <div className="realm-wiki-editor min-h-64 rounded-lg border border-line bg-surface-sunken" />;

  return (
    <div className="space-y-2">
      <div className="rounded-lg border border-line bg-surface-sunken">
        <div className="space-y-1.5 border-b border-line-subtle px-2 py-1.5">
          <Toolbar editor={editor} labels={labels} tableLabels={tableLabels} onWikiLink={() => setPicker('wiki')} onLink={() => setPicker('link')} onSecret={onSecret} />
          <TableTools editor={editor} labels={tableLabels} />
        </div>
        <BubbleMenu editor={editor} shouldShow={({ editor: current, from, to }) => from !== to && current.isFocused}>
          <div className="rounded-lg border border-line bg-surface px-2 py-1 shadow-lg">
            <Toolbar editor={editor} labels={labels} tableLabels={tableLabels} onWikiLink={() => setPicker('wiki')} onLink={() => setPicker('link')} onSecret={onSecret} />
          </div>
        </BubbleMenu>
        <EditorContent editor={editor} className="realm-wiki-editor realm-wiki-text" />
      </div>
      <p className="text-2xs text-fg-muted">{labels.shortcuts}</p>
      {secrets && <p className="text-2xs text-fg-muted">{secrets.t.secrets.hint}</p>}
      {picker === 'secret' && secrets && <SecretPicker editor={editor} config={secrets} labels={labels} onClose={() => setPicker(null)} />}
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

/** Marks the selection (or the passage under the cursor) as secret for an audience */
function SecretPicker({ editor, config, labels, onClose }: { editor: Editor; config: WikiSecretsConfig; labels: Labels; onClose: () => void }) {
  const t = config.t.secrets;
  const active = editor.isActive('secret');
  const current = editor.getAttributes('secret') as { fid?: string; audience?: string; veil?: WikiVeil; hint?: string | null };
  const [audience, setAudience] = useState(active && current.audience ? current.audience : 'gm');
  const [veiled, setVeiled] = useState(active ? current.veil === 'veiled' : false);
  const [hint, setHint] = useState(active ? (current.hint ?? '') : '');
  const empty = editor.state.selection.empty && !active;

  const apply = () => {
    const chain = editor.chain().focus();
    if (active) chain.extendMarkRange('secret');
    // A passage keeps its id, so saving updates its fragment instead of replacing it
    const text = veiled ? (cleanVeilHint(hint) ?? null) : null;
    chain.setMark('secret', { fid: active && current.fid ? current.fid : config.newId(), audience, veil: veiled ? 'veiled' : 'hidden', hint: text }).run();
    onClose();
  };
  const reveal = () => {
    editor.chain().focus().extendMarkRange('secret').unsetMark('secret').run();
    onClose();
  };
  return (
    <div className="space-y-3 rounded-lg border border-line-accent bg-surface p-3" role="group" aria-label={labels.secret}>
      <p className="text-sm font-medium text-fg">{t.title}</p>
      {empty ? (
        <p className="text-xs text-fg-muted">{t.selectFirst}</p>
      ) : (
        <>
          <AudiencePicker value={audience} onChange={setAudience} options={config.options} t={config.t.audience} />
          <Toggle checked={veiled} onChange={setVeiled} label={t.veiled} description={veiled ? t.veiledHint : t.hiddenHint} />
          {veiled && <TextField label={t.veilText} value={hint} onChange={setHint} maxLength={VEIL_HINT_MAX} hint={t.veilTextHint} />}
        </>
      )}
      <div className="flex flex-wrap gap-2">
        {!empty && (
          <Button type="button" variant="primary" size="sm" icon="eye-off" onClick={apply}>
            {t.apply}
          </Button>
        )}
        {active && (
          <Button type="button" variant="secondary" size="sm" icon="eye" onClick={reveal}>
            {t.reveal}
          </Button>
        )}
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          {labels.cancel}
        </Button>
      </div>
    </div>
  );
}
