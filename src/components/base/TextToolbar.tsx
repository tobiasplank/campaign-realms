/**
 * Tools of the rich text editors (wiki and planning, redesign, plan
 * 20261230_plan_redesign_foundation.md): the kind of paragraph, bold, italic,
 * a list and the link within the campaign lie open; the rest waits behind the
 * three dots, so the row fits on a phone.
 */
import { useEditorState, type Editor } from '@tiptap/react';
import ActionMenu, { type ActionMenuItem } from './ActionMenu';
import Icon, { type IconName } from './Icon';
import { insertTable, type TableLabels } from './TableTools';
import { useWide } from '../../lib/ui/useWide';
import type { TranslationDictionary } from '../../i18n/en';
import '../../styles/writing.css';

type Level = 1 | 2 | 3 | 4 | 5 | 6;
type Labels = Pick<TranslationDictionary['planning']['editor'], 'label' | 'blockType' | 'paragraph' | 'heading' | 'bold' | 'italic' | 'underline' | 'strike' | 'bulletList' | 'orderedList' | 'quote' | 'link' | 'unlink' | 'more'>;

interface TextToolbarProps {
  editor: Editor;
  labels: Labels;
  tableLabels: TableLabels;
  headings: readonly Level[];
  /** The link to another entry: its name, the mark it sets and what opens the choice */
  inside: { label: string; mark: string; open: () => void };
  onLink: () => void;
  /** Hides the marked passage */
  secret?: { label: string; open: () => void };
}

export default function TextToolbar({ editor, labels, tableLabels, headings, inside, onLink, secret }: TextToolbarProps) {
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      block: headings.find((level) => current.isActive('heading', { level })) ?? 0,
      bold: current.isActive('bold'),
      italic: current.isActive('italic'),
      underline: current.isActive('underline'),
      strike: current.isActive('strike'),
      bulletList: current.isActive('bulletList'),
      orderedList: current.isActive('orderedList'),
      blockquote: current.isActive('blockquote'),
      table: current.isActive('table'),
      link: current.isActive('link') || current.isActive(inside.mark),
      secret: current.isActive('secret'),
    }),
  });
  // On phones the list, on very small ones italic too waits behind the dots, so all stays one row
  const roomForList = useWide('30rem');
  const roomForItalic = useWide('22.5rem');
  const chain = () => editor.chain().focus();
  const button = (icon: IconName, label: string, active: boolean, run: () => void) => (
    // The cursor stays in the text while a tool is pressed
    <button type="button" className="realm-text-tool" aria-label={label} aria-pressed={active} title={label} onMouseDown={(event) => event.preventDefault()} onClick={run}>
      <Icon name={icon} />
    </button>
  );
  const blockName = (level: number) => (level === 0 ? labels.paragraph : labels.heading.replace('{level}', String(level)));
  const more: ActionMenuItem[] = [
    ...(roomForItalic ? [] : [{ id: 'italic', label: labels.italic, icon: 'italic' as const, selected: state.italic, onSelect: () => void chain().toggleItalic().run() }]),
    ...(roomForList ? [] : [{ id: 'list', label: labels.bulletList, icon: 'list' as const, selected: state.bulletList, onSelect: () => void chain().toggleBulletList().run() }]),
    { id: 'underline', label: labels.underline, icon: 'underline', selected: state.underline, onSelect: () => chain().toggleUnderline().run() },
    { id: 'strike', label: labels.strike, icon: 'strikethrough', selected: state.strike, onSelect: () => chain().toggleStrike().run() },
    { id: 'quote', label: labels.quote, icon: 'quote', selected: state.blockquote, onSelect: () => chain().toggleBlockquote().run() },
    { id: 'ordered', label: labels.orderedList, icon: 'list-ordered', selected: state.orderedList, onSelect: () => chain().toggleOrderedList().run() },
    ...(state.table ? [] : [{ id: 'table', label: tableLabels.insert, icon: 'table' as const, onSelect: () => void insertTable(editor) }]),
    { id: 'link', label: labels.link, icon: 'globe', onSelect: onLink },
    ...(state.link
      ? [
          {
            id: 'unlink',
            label: labels.unlink,
            icon: 'link-off' as const,
            onSelect: () => void chain().extendMarkRange('link').unsetLink().extendMarkRange(inside.mark).unsetMark(inside.mark).run(),
          },
        ]
      : []),
  ];
  return (
    <div className="realm-text-tools" role="toolbar" aria-label={labels.label}>
      <ActionMenu
        label={labels.blockType}
        align="left"
        trigger={{ icon: 'chevron-down', className: 'realm-text-tool realm-text-tool--block', text: blockName(state.block) }}
        items={[0, ...headings].map((level) => ({
          id: String(level),
          label: blockName(level),
          selected: state.block === level,
          onSelect: () => {
            const heading = headings.find((item) => item === level);
            if (heading === undefined) chain().setParagraph().run();
            else chain().setHeading({ level: heading }).run();
          },
        }))}
      />
      {button('bold', labels.bold, state.bold, () => chain().toggleBold().run())}
      {roomForItalic && button('italic', labels.italic, state.italic, () => chain().toggleItalic().run())}
      {roomForList && button('list', labels.bulletList, state.bulletList, () => chain().toggleBulletList().run())}
      {button('link', inside.label, false, inside.open)}
      {secret && button('eye-off', secret.label, state.secret, secret.open)}
      <ActionMenu label={labels.more} items={more} />
    </div>
  );
}
