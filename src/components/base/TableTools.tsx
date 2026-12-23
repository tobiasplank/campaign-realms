/**
 * Table buttons of the rich text editors (wiki and planning, plan
 * 20261221_plan_next_stage/04, FB-22): rows and columns of the table the
 * cursor stands in. Outside a table it shows nothing.
 */
import { useEditorState, type Editor } from '@tiptap/react';
import Button from './Button';
import type { TranslationDictionary } from '../../i18n/en';

export type TableLabels = TranslationDictionary['ui']['tables'];

/** A new table: two columns and a header row above two empty rows */
export const insertTable = (editor: Editor) => editor.chain().focus().insertTable({ rows: 3, cols: 2, withHeaderRow: true }).run();

export default function TableTools({ editor, labels }: { editor: Editor; labels: TableLabels }) {
  const inside = useEditorState({ editor, selector: ({ editor: current }) => current.isActive('table') });
  if (!inside) return null;
  const chain = () => editor.chain().focus();
  // Keeps the cursor in its cell while a button is pressed
  const keep = (event: { preventDefault: () => void }) => event.preventDefault();
  return (
    <div className="flex flex-wrap items-center gap-1 border-t border-line-subtle pt-1.5" role="group" aria-label={labels.label}>
      <Button size="sm" variant="ghost" icon="plus" onMouseDown={keep} onClick={() => chain().addRowAfter().run()}>
        {labels.addRow}
      </Button>
      <Button size="sm" variant="ghost" icon="plus" onMouseDown={keep} onClick={() => chain().addColumnAfter().run()}>
        {labels.addColumn}
      </Button>
      <Button size="sm" variant="ghost" icon="minus" onMouseDown={keep} onClick={() => chain().deleteRow().run()}>
        {labels.removeRow}
      </Button>
      <Button size="sm" variant="ghost" icon="minus" onMouseDown={keep} onClick={() => chain().deleteColumn().run()}>
        {labels.removeColumn}
      </Button>
      <Button size="sm" variant="ghost" icon="trash" tone="danger-hover" onMouseDown={keep} onClick={() => chain().deleteTable().run()}>
        {labels.remove}
      </Button>
    </div>
  );
}
