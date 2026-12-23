/**
 * Tables in the TipTap editors of wiki and planning (plan
 * 20261221_plan_next_stage/04, FB-22). Besides the table nodes: Enter after
 * a Markdown header line and its line of dashes turns both into a table,
 * and pasted text with a Markdown table arrives as formatted text. Works
 * without a DOM, because the assistant builds the planning schema with it.
 */
import { Extension, type AnyExtension } from '@tiptap/core';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import { Fragment, Slice } from '@tiptap/pm/model';
import { Plugin, TextSelection } from '@tiptap/pm/state';
import { hasMarkdownTable, markdownToDoc } from '../textImport/markdown';

const MarkdownTables = Extension.create({
  name: 'markdownTables',
  // Before the editor's own Enter
  priority: 1000,
  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => {
        const { state, view } = editor;
        const { $from, empty } = state.selection;
        if (!empty || $from.parent.type.name !== 'paragraph' || $from.parentOffset !== $from.parent.content.size) return false;
        const index = $from.index(-1);
        const header = index > 0 ? $from.node(-1).child(index - 1) : null;
        if (header?.type.name !== 'paragraph') return false;
        const [table, ...rest] = markdownToDoc(`${header.textContent}\n${$from.parent.textContent}\n|`).content;
        if (table?.type !== 'table' || rest.length > 0) return false;
        const node = state.schema.nodeFromJSON(table);
        const start = $from.before() - header.nodeSize;
        const tr = state.tr.replaceWith(start, $from.after(), node);
        // Into the first cell below the header
        const row = start + 1 + node.child(0).nodeSize;
        view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(row + 1))).scrollIntoView());
        return true;
      },
    };
  },
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          handlePaste: (view, event) => {
            const text = event.clipboardData?.getData('text/plain') ?? '';
            const { schema, selection, tr } = view.state;
            // Inside a cell it stays text: tables in tables can't be read as Markdown again
            const inCell = Array.from({ length: selection.$from.depth }, (_, depth) => selection.$from.node(depth + 1)).some((node) => node.type.name === 'table');
            if (inCell || !hasMarkdownTable(text)) return false;
            const nodes = markdownToDoc(text).content.map((node) => schema.nodeFromJSON(node));
            view.dispatch(tr.replaceSelection(new Slice(Fragment.from(nodes), 0, 0)).scrollIntoView());
            return true;
          },
        },
      }),
    ];
  },
});

export const tableExtensions = (): AnyExtension[] => [Table.configure({ resizable: false }), TableRow, TableHeader, TableCell, MarkdownTables];
