/**
 * Table of a rich text (wiki articles and planning entries, plan
 * 20261221_plan_next_stage/04, FB-22). Wide tables scroll sideways inside
 * their own box, so the page never does.
 */
import type { ReactNode } from 'react';
import type { CellAttrs } from '../../lib/wiki/tables';

interface TableNode {
  type: string;
  attrs?: CellAttrs;
  content?: TableNode[];
}

const ALIGN = { left: 'text-left', center: 'text-center', right: 'text-right' } as const;

export default function DocTable<N extends TableNode>({ node, renderBlock }: { node: N & { content?: N[] }; renderBlock: (node: N, index: number) => ReactNode }) {
  const rows = (node.content ?? []) as (N & { content?: N[] })[];
  const isHead = (row: TableNode | undefined) => Boolean(row?.content?.length) && row!.content!.every((cell) => cell.type === 'tableHeader');
  const head = isHead(rows[0]) ? rows.slice(0, 1) : [];
  const renderRow = (row: N & { content?: N[] }, rowIndex: number, inHead: boolean) => (
    <tr key={rowIndex}>
      {(row.content ?? []).map((cell, index) => {
        const Tag = cell.type === 'tableHeader' ? 'th' : 'td';
        return (
          <Tag key={index} colSpan={cell.attrs?.colspan} rowSpan={cell.attrs?.rowspan} scope={Tag === 'th' ? (inHead ? 'col' : 'row') : undefined} className={cell.attrs?.align && ALIGN[cell.attrs.align]}>
            {((cell.content ?? []) as N[]).map(renderBlock)}
          </Tag>
        );
      })}
    </tr>
  );
  return (
    <div className="realm-doc-table realm-surface">
      <table>
        {head.length > 0 && <thead>{head.map((row, index) => renderRow(row, index, true))}</thead>}
        <tbody>{rows.slice(head.length).map((row, index) => renderRow(row, index, false))}</tbody>
      </table>
    </div>
  );
}
