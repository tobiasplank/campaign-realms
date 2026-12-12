/**
 * RulesText: renders rules Markdown (SRD descriptions, campaign content) as
 * React elements via the parser in src/lib/ui/markdown.ts. No HTML string is
 * built, so texts can never inject markup.
 */
import { Fragment, useMemo, type ReactNode } from 'react';
import { parseMarkdown, type MarkdownInline, type TableAlign } from '../../lib/ui/markdown';

interface RulesTextProps {
  text: string;
  className?: string;
}

function renderInline(nodes: MarkdownInline[]): ReactNode {
  return nodes.map((node, index) => {
    if (node.type === 'text') return <Fragment key={index}>{node.text}</Fragment>;
    if (node.type === 'strong') return <strong key={index} className="font-semibold text-fg">{renderInline(node.children)}</strong>;
    return <em key={index}>{renderInline(node.children)}</em>;
  });
}

const ALIGN_CLASS: Record<Exclude<TableAlign, null>, string> = { left: 'text-left', center: 'text-center', right: 'text-right' };
const alignClass = (align: TableAlign) => (align ? ALIGN_CLASS[align] : 'text-left');

export default function RulesText({ text, className }: RulesTextProps) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  return (
    <div className={className ? `space-y-2 text-xs text-fg-secondary leading-relaxed ${className}` : 'space-y-2 text-xs text-fg-secondary leading-relaxed'}>
      {blocks.map((block, index) => {
        if (block.type === 'paragraph') return <p key={index}>{renderInline(block.children)}</p>;
        if (block.type === 'list') {
          return (
            <ul key={index} className="list-disc pl-5 space-y-1">
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex}>{renderInline(item)}</li>
              ))}
            </ul>
          );
        }
        return (
          <div key={index} className="overflow-x-auto rounded-md border border-line-subtle">
            <table className="w-full border-collapse text-xs">
              <thead className="bg-surface-sunken">
                <tr>
                  {block.header.map((cell, cellIndex) => (
                    <th key={cellIndex} scope="col" className={`px-2 py-1.5 font-semibold text-fg border-b border-line-subtle ${alignClass(block.align[cellIndex])}`}>
                      {renderInline(cell)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, rowIndex) => (
                  <tr key={rowIndex} className="border-t border-line-subtle first:border-t-0">
                    {row.map((cell, cellIndex) => (
                      <td key={cellIndex} className={`px-2 py-1 ${alignClass(block.align[cellIndex])}`}>
                        {renderInline(cell)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </div>
  );
}
