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
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Button from '../base/Button';
import ChoiceRows from '../base/ChoiceRows';
import Icon from '../base/Icon';
import SearchField from '../base/SearchField';
import TableTools, { type TableLabels } from '../base/TableTools';
import TextField from '../base/TextField';
import TextToolbar from '../base/TextToolbar';
import Toggle from '../base/Toggle';
import type { TranslationDictionary } from '../../i18n/en';
import { scrollBehavior } from '../../lib/ui/motion';
import { cleanVeilHint, parseWikiDoc, safeHref, VEIL_HINT_MAX, veilVariant, type WikiDoc, type WikiVeil } from '../../lib/wiki/doc';
import type { WikiItem } from '../../lib/wiki/graph';
import { tableExtensions } from '../../lib/wiki/tableEditing';
import AudiencePicker, { type AudienceOptions } from './AudiencePicker';
import '../../styles/writing.css';
import '../../styles/campaign.css';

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
  const secretHint = secrets?.t.secrets.hint.split('{icon}') ?? [];
  const onSecret = secrets ? () => setPicker('secret') : undefined;

  if (!editor) return <div className="realm-input min-h-64" />;

  return (
    <div className="space-y-4">
      <div>
        <TextToolbar
          editor={editor}
          labels={labels}
          tableLabels={tableLabels}
          headings={HEADINGS}
          inside={{ label: labels.wikiLink, mark: 'wikiLink', open: () => setPicker('wiki') }}
          onLink={() => setPicker('link')}
          secret={onSecret && { label: labels.secret, open: onSecret }}
        />
        <TableTools editor={editor} labels={tableLabels} />
        <EditorContent editor={editor} className="realm-input realm-wiki-editor realm-wiki-text realm-wiki-text--story" />
      </div>
      {picker === 'secret' && secrets && <SecretPicker editor={editor} config={secrets} labels={labels} onClose={() => setPicker(null)} />}
      {picker === 'wiki' && <WikiLinkPicker editor={editor} entries={entries} labels={labels} clearLabel={clearLabel} onClose={() => setPicker(null)} />}
      {picker === 'link' && <LinkInput editor={editor} labels={labels} onClose={() => setPicker(null)} />}
      <div className="space-y-1 text-2xs text-fg-secondary">
        {secrets && (
          <p>
            {/* The tool shows only its sign, so the sentence shows it too */}
            {secretHint[0]}
            <Icon name="eye-off" className="inline align-text-bottom" />
            {secretHint[1]}
          </p>
        )}
        <details>
          <summary className="realm-text-fold">{labels.shortcutsShow}</summary>
          <p>{labels.shortcuts}</p>
        </details>
      </div>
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
    <div className="realm-surface space-y-2 p-4">
      <div className="flex items-end gap-2">
        <SearchField className="flex-1" label={labels.wikiLinkPick} value={query} onChange={setQuery} clearLabel={clearLabel} />
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          {labels.cancel}
        </Button>
      </div>
      {results.length === 0 ? (
        <p className="text-fg-secondary">{labels.noEntries}</p>
      ) : (
        <ul className="grid sm:grid-cols-2">
          {results.map((entry) => (
            <li key={entry.id}>
              <button type="button" className="min-h-11 w-full truncate px-2 py-1 text-left font-medium text-fg hover:text-accent" onClick={() => apply(entry)}>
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
    // Not a form of its own: the player's text editing is one already
    <div className="realm-surface flex flex-wrap items-end gap-2 p-4">
      <TextField className="min-w-64 flex-1" label={labels.linkUrl} value={url} onChange={setUrl} maxLength={2000} />
      <Button type="button" variant="secondary" size="sm" disabled={!href} onClick={apply}>
        {labels.linkApply}
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={onClose}>
        {labels.cancel}
      </Button>
    </div>
  );
}

/** Marks the selection (or the passage under the cursor) as secret for an audience */
function SecretPicker({ editor, config, labels, onClose }: { editor: Editor; config: WikiSecretsConfig; labels: Labels; onClose: () => void }) {
  const t = config.t.secrets;
  const active = editor.isActive('secret');
  const current = editor.getAttributes('secret') as { fid?: string; audience?: string; veil?: WikiVeil; hint?: string | null };
  const [audience, setAudience] = useState(active && current.audience ? current.audience : 'gm');
  const [chosen, setChosen] = useState(audience !== 'gm');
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
  // It opens below the text, on phones out of sight
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    panel.current?.scrollIntoView({ block: 'nearest', behavior: scrollBehavior() });
    panel.current?.focus({ preventScroll: true });
  }, []);
  return (
    <section ref={panel} tabIndex={-1} className="scroll-mb-28 space-y-4" aria-label={t.title}>
      {empty ? (
        <p className="text-fg-secondary">{t.selectFirst}</p>
      ) : (
        <>
          <h2 className="realm-section-title">{t.title}</h2>
          <ChoiceRows
            label={t.title}
            hideLabel
            value={chosen ? 'chosen' : 'gm'}
            onChange={(scope) => {
              setChosen(scope === 'chosen');
              if (scope === 'gm') setAudience('gm');
            }}
            options={[
              { value: 'chosen', label: t.chosen, detail: audience === 'gm' ? undefined : config.labelOf(audience) },
              { value: 'gm', label: t.dmOnly },
            ]}
          />
          {chosen && <AudiencePicker value={audience} onChange={setAudience} options={config.options} t={config.t.audience} />}
          <div className="realm-surface px-4 py-2">
            <Toggle checked={veiled} onChange={setVeiled} label={t.veiled} description={veiled ? t.veiledHint : t.hiddenHint} />
          </div>
          {veiled && <TextField label={t.veilText} value={hint} onChange={setHint} maxLength={VEIL_HINT_MAX} hint={t.veilTextHint} />}
        </>
      )}
      <div className="-ml-2 flex flex-wrap gap-x-4">
        {!empty && (
          <Button type="button" variant="ghost" icon="eye-off" onClick={apply}>
            {t.apply}
          </Button>
        )}
        {active && (
          <Button type="button" variant="ghost" icon="eye" onClick={reveal}>
            {t.reveal}
          </Button>
        )}
        <Button type="button" variant="ghost" onClick={onClose}>
          {labels.cancel}
        </Button>
      </div>
    </section>
  );
}
