/**
 * Plain text field with @-mentions (phase M): a small TipTap editor whose
 * value stays a plain string with `@[ref]` tokens. Typing @ (or the button)
 * opens the picker: filter by kind, search, arrow keys and Enter. Mentions
 * show as chips with the name the reader resolves; the stored text never
 * holds a name.
 */
import { createContext, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Node, mergeAttributes, type Range } from '@tiptap/core';
import { Placeholder } from '@tiptap/extensions';
import { EditorContent, NodeViewWrapper, ReactNodeViewRenderer, useEditor, type NodeViewProps } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Button from '../base/Button';
import Icon from '../base/Icon';
import { MENTION_ICONS, MentionPicker, searchMentions, useMentions, type MentionGroup, type MentionTarget } from './mentions';
import { isMentionRef, mentionDocPosition, mentionDocToText, mentionQuery, mentionToken, textToMentionDoc } from '../../lib/mentions';
import { fieldReplaced } from '../../lib/ui/unsavedText';
import '../../styles/writing.css';
import '../../i18n/parts/campaign';

/**
 * Secret passages in the editor (phase Q2, src/lib/textFragments): the
 * toolbar button turns the selection (or nothing, at the cursor) into a
 * passage the parent stores for an audience; chips open it for editing.
 */
export interface EditorSecrets {
  buttonLabel: string;
  /** Chip text of a passage ("Secret: Party A") */
  chipLabel: (id: string) => string;
  /** The parent asks for audience and text; `place` puts the token where the selection was */
  onRequest: (selected: string, place: (id: string) => void) => void;
  onEdit: (id: string) => void;
}

const SecretsContext = createContext<EditorSecrets | null>(null);

function SecretNodeView({ id }: { id: string }) {
  const secrets = useContext(SecretsContext);
  const directory = useMentions();
  return (
    <NodeViewWrapper as="span" className="realm-mention realm-mention--secret" data-mention="">
      <Icon name="eye-off" size="1em" />
      {secrets ? (
        <button type="button" className="realm-mention__secret" onClick={() => secrets.onEdit(id)}>
          {secrets.chipLabel(id)}
        </button>
      ) : (
        <span>{directory?.dictionary.secretPassages.chipUnknown ?? '...'}</span>
      )}
    </NodeViewWrapper>
  );
}

function MentionNodeView(props: NodeViewProps) {
  const ref = String(props.node.attrs.ref ?? '');
  if (ref.startsWith('veil:')) return <SecretNodeView id={ref.slice('veil:'.length)} />;
  return <MentionChipView refValue={ref} />;
}

function MentionChipView({ refValue: ref }: { refValue: string }) {
  const directory = useMentions();
  const target = directory?.resolve(ref) ?? null;
  const needsSrd = !target && ref.startsWith('srd:') && directory?.srdState === 'idle';
  const loadSrd = directory?.loadSrd;
  useEffect(() => {
    if (needsSrd) loadSrd?.();
  }, [needsSrd, loadSrd]);
  return (
    <NodeViewWrapper as="span" className={target ? 'realm-mention' : 'realm-mention realm-mention--unknown'} data-mention="">
      {target && <Icon name={MENTION_ICONS[target.group]} size="1em" />}
      {target ? target.name : `@${directory?.dictionary.mentions.unknown ?? '?'}`}
    </NodeViewWrapper>
  );
}

const MentionNode = Node.create({
  name: 'mention',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      ref: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-ref'),
        renderHTML: (attributes) => ({ 'data-ref': attributes.ref }),
      },
    };
  },
  parseHTML() {
    return [{ tag: 'span[data-mention]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes({ 'data-mention': '' }, HTMLAttributes)];
  },
  renderText({ node }) {
    return isMentionRef(node.attrs.ref) ? mentionToken(node.attrs.ref) : '';
  },
  addNodeView() {
    return ReactNodeViewRenderer(MentionNodeView, { as: 'span' });
  },
});

export type EditorStart = 'write' | 'mention' | 'secret';

/** Offsets in the plain text; the same twice for a cursor */
export interface TextRange {
  from: number;
  to: number;
}

export interface MentionTextEditorProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  maxLength?: number;
  placeholder?: string;
  hint?: string;
  hideLabel?: boolean;
  /** Smaller editor for comments */
  compact?: boolean;
  className?: string;
  /** DM roles: secret passages */
  secrets?: EditorSecrets;
  /** What the member asked for before the editor was there (MentionField.tsx): the cursor, the mention list or a secret passage */
  startWith?: EditorStart;
  /** With 'write': what was selected in the plain text, or where the cursor stood; without it goes to the end */
  startAt?: TextRange;
  /** The field text was typed into before the editor took its place, so that it still counts as unsaved */
  typedIn?: RefObject<HTMLElement | null>;
}

interface PickerState {
  query: string;
  /** Range of "@query" in the document; null when opened by the button */
  range: Range | null;
}

export default function MentionTextEditor(props: MentionTextEditorProps) {
  const directory = useMentions();
  const labels = directory?.dictionary.mentions;
  const labelId = useId();
  const hintId = useId();
  const listId = useId();
  const changeRef = useRef(props.onChange);
  changeRef.current = props.onChange;
  const emitted = useRef(props.value);
  const [picker, setPicker] = useState<PickerState | null>(() => (props.startWith === 'mention' ? { query: '', range: null } : null));
  const [group, setGroup] = useState<MentionGroup | 'all'>('all');
  const [active, setActive] = useState(0);
  const [length, setLength] = useState(props.value.length);

  const options = useMemo(() => (picker && directory ? searchMentions(directory.targets, picker.query, group) : []), [picker, directory, group]);
  const state = useRef({ picker, options, active });
  state.current = { picker, options, active };

  // SRD names load once the picker opens
  useEffect(() => {
    if (picker) directory?.loadSrd();
  }, [picker, directory]);

  const editor = useEditor({
    // Only ever drawn in the browser (MentionField.tsx), and there at once: see the handover of the cursor below
    immediatelyRender: true,
    extensions: [
      StarterKit.configure({
        heading: false,
        bulletList: false,
        orderedList: false,
        listItem: false,
        listKeymap: false,
        blockquote: false,
        codeBlock: false,
        code: false,
        horizontalRule: false,
        bold: false,
        italic: false,
        strike: false,
        underline: false,
        link: false,
      }),
      MentionNode,
      Placeholder.configure({ placeholder: props.placeholder ?? '' }),
    ],
    content: textToMentionDoc(props.value),
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-labelledby': labelId,
        ...(props.hint ? { 'aria-describedby': hintId } : {}),
      },
      handleKeyDown: (_view, event) => {
        const current = state.current;
        if (!current.picker) return false;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          if (current.options.length === 0) return true;
          const step = event.key === 'ArrowDown' ? 1 : -1;
          setActive((current.active + step + current.options.length) % current.options.length);
          return true;
        }
        if (event.key === 'Enter' || event.key === 'Tab') {
          const target = current.options[current.active];
          if (!target) return false;
          pick(target);
          return true;
        }
        if (event.key === 'Escape') {
          setPicker(null);
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor: current }) => {
      const text = mentionDocToText(current.getJSON());
      emitted.current = text;
      setLength(text.length);
      changeRef.current(text);
    },
    onTransaction: ({ editor: current }) => {
      const { selection } = current.state;
      if (!selection.empty) {
        setPicker((open) => (open?.range ? null : open));
        return;
      }
      const { $from } = selection;
      const before = $from.parent.textBetween(0, $from.parentOffset, undefined, '￼');
      const query = mentionQuery(before);
      if (query === null) {
        setPicker((open) => (open?.range ? null : open));
        return;
      }
      setPicker((open) => {
        if (open && !open.range) return open;
        if (open?.query !== query) setActive(0);
        return { query, range: { from: $from.pos - query.length - 1, to: $from.pos } };
      });
    },
  });

  const { typedIn } = props;
  useLayoutEffect(() => {
    if (typedIn?.current) fieldReplaced(typedIn.current, editor.view.dom);
  }, [editor, typedIn]);

  // The plain field leaves the page in this very step: focused any later, the next keys would go nowhere
  const cursorAsked = useRef(props.startWith === 'write');
  useLayoutEffect(() => {
    if (!cursorAsked.current) return;
    cursorAsked.current = false;
    const { from, to } = props.startAt ?? { from: props.value.length, to: props.value.length };
    editor.commands.setTextSelection({ from: mentionDocPosition(props.value, from), to: mentionDocPosition(props.value, to) });
    editor.view.focus();
  });

  // A value set from outside (form reset) replaces the content
  useEffect(() => {
    if (props.value === emitted.current) return;
    emitted.current = props.value;
    editor.commands.setContent(textToMentionDoc(props.value), { emitUpdate: false });
    setLength(props.value.length);
  }, [editor, props.value]);

  function requestSecret() {
    if (!props.secrets) return;
    const { from, to } = editor.state.selection;
    const content = editor.state.doc.slice(from, to).content.toJSON() as { type: string }[] | null;
    const blocks = (content ?? []).some((node) => node.type === 'paragraph') ? content ?? [] : [{ type: 'paragraph', content: content ?? [] }];
    const selected = mentionDocToText({ content: blocks as Parameters<typeof mentionDocToText>[0]['content'] }).trim();
    props.secrets.onRequest(selected, (id) => {
      editor.chain().focus().insertContentAt({ from, to }, [{ type: 'mention', attrs: { ref: `veil:${id}` } }]).run();
    });
  }

  // Once, at the start
  const secretAsked = useRef(props.startWith === 'secret');
  useEffect(() => {
    if (!secretAsked.current) return;
    secretAsked.current = false;
    requestSecret();
  });

  function pick(target: MentionTarget) {
    const range = state.current.picker?.range;
    const chain = editor.chain().focus();
    if (range) chain.deleteRange(range);
    chain.insertContent([{ type: 'mention', attrs: { ref: target.ref } }, { type: 'text', text: ' ' }]).run();
    setPicker(null);
    setGroup('all');
  }

  const over = props.maxLength !== undefined && length > props.maxLength;
  return (
    <div className={`space-y-1.5 ${props.className ?? ''}`}>
      <div className="flex items-end justify-between gap-2">
        <span id={labelId} className={props.hideLabel ? 'sr-only' : 'block text-xs font-medium text-fg-secondary'}>
          {props.label}
        </span>
        <span className="flex flex-wrap gap-1">
          {props.secrets && (
            <Button type="button" size="sm" variant="ghost" icon="eye-off" onMouseDown={(event) => event.preventDefault()} onClick={requestSecret}>
              {props.secrets.buttonLabel}
            </Button>
          )}
          {labels && directory && (
            <Button type="button" size="sm" variant="ghost" icon="at-sign" onClick={() => setPicker((open) => (open ? null : { query: '', range: null }))} aria-expanded={picker !== null}>
              {labels.insert}
            </Button>
          )}
        </span>
      </div>
      <div className="rounded-lg border border-line bg-surface-sunken focus-within:border-line-strong">
        <SecretsContext.Provider value={props.secrets ?? null}>
          <EditorContent editor={editor} className={`realm-mention-editor text-sm text-fg ${props.compact ? 'realm-mention-editor--compact' : ''}`} />
        </SecretsContext.Provider>
      </div>
      {picker && labels && (
        <MentionPicker
          labels={labels}
          options={options}
          active={Math.min(active, Math.max(0, options.length - 1))}
          group={group}
          onGroup={(next) => {
            setGroup(next);
            setActive(0);
          }}
          onPick={pick}
          onHover={setActive}
          loading={directory?.srdState === 'loading'}
          listId={listId}
          search={
            picker.range
              ? undefined
              : {
                  value: picker.query,
                  onChange: (query) => {
                    setPicker({ query, range: null });
                    setActive(0);
                  },
                  onKeyDown: (event) => {
                    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                      event.preventDefault();
                      if (options.length === 0) return;
                      setActive((active + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
                    } else if (event.key === 'Enter') {
                      event.preventDefault();
                      const target = options[active];
                      if (target) pick(target);
                    } else if (event.key === 'Escape') setPicker(null);
                  },
                }
          }
        />
      )}
      <div className="flex justify-between gap-2">
        {props.hint ? (
          <p id={hintId} className="text-2xs text-fg-muted">
            {props.hint}
          </p>
        ) : (
          <span />
        )}
        {props.maxLength !== undefined && (
          <span className={`text-2xs ${over ? 'text-danger' : 'text-fg-faint'}`}>
            {length}/{props.maxLength}
          </span>
        )}
      </div>
    </div>
  );
}
