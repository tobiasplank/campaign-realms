/**
 * Renders a parsed wiki document (src/lib/wiki/doc.ts) as React elements;
 * no HTML string is ever built. Wiki links open the linked entry when the
 * reader can see it and stay plain text otherwise.
 */
import { Fragment, type ReactNode } from 'react';
import { docHeadings, safeHref, type WikiDoc, type WikiMark, type WikiNode } from '../../lib/wiki/doc';

export interface WikiDocViewProps {
  doc: WikiDoc;
  /** Target of a wiki link the reader can see, or null */
  linkTarget: (id: string) => { href: string; title: string } | null;
  onOpen: (href: string) => void;
}

function applyMark(mark: WikiMark, children: ReactNode, props: WikiDocViewProps, key: number): ReactNode {
  switch (mark.type) {
    case 'bold':
      return <strong key={key}>{children}</strong>;
    case 'italic':
      return <em key={key}>{children}</em>;
    case 'underline':
      return <u key={key}>{children}</u>;
    case 'strike':
      return <s key={key}>{children}</s>;
    case 'link': {
      const href = safeHref(mark.attrs?.href);
      return href ? (
        <a key={key} href={href} target="_blank" rel="noopener noreferrer nofollow">
          {children}
        </a>
      ) : (
        <Fragment key={key}>{children}</Fragment>
      );
    }
    case 'wikiLink': {
      const target = mark.attrs?.id ? props.linkTarget(mark.attrs.id) : null;
      if (!target) return <span key={key} className="realm-wiki-link--missing">{children}</span>;
      return (
        <a
          key={key}
          className="realm-wiki-link"
          href={target.href}
          title={target.title}
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
            event.preventDefault();
            props.onOpen(target.href);
          }}
        >
          {children}
        </a>
      );
    }
  }
}

function renderInline(node: WikiNode, index: number, props: WikiDocViewProps): ReactNode {
  if (node.type === 'hardBreak') return <br key={index} />;
  let element: ReactNode = node.text ?? '';
  // Links outermost, so bold text inside a link stays one link
  const marks = [...(node.marks ?? [])].sort((a, b) => Number(a.type === 'link' || a.type === 'wikiLink') - Number(b.type === 'link' || b.type === 'wikiLink'));
  marks.forEach((mark, markIndex) => {
    element = applyMark(mark, element, props, markIndex);
  });
  return <Fragment key={index}>{element}</Fragment>;
}

export default function WikiDocView(props: WikiDocViewProps) {
  const anchors = docHeadings(props.doc);
  let headingIndex = 0;

  const renderBlock = (node: WikiNode, index: number): ReactNode => {
    const children = () => (node.content ?? []).map((child, childIndex) => renderBlock(child, childIndex));
    const inline = () => (node.content ?? []).map((child, childIndex) => renderInline(child, childIndex, props));
    switch (node.type) {
      case 'paragraph':
        return <p key={index}>{inline()}</p>;
      case 'heading': {
        const level = Math.min(6, Math.max(1, node.attrs?.level ?? 2));
        const hasText = (node.content ?? []).some((child) => (child.text ?? '').trim());
        const anchor = hasText ? anchors[headingIndex++]?.anchor : undefined;
        const Tag = `h${level}` as 'h1';
        return (
          <Tag key={index} id={anchor ? `wiki-${anchor}` : undefined}>
            {inline()}
          </Tag>
        );
      }
      case 'bulletList':
        return <ul key={index}>{children()}</ul>;
      case 'orderedList':
        return (
          <ol key={index} start={node.attrs?.start}>
            {children()}
          </ol>
        );
      case 'listItem':
        return <li key={index}>{children()}</li>;
      case 'blockquote':
        return <blockquote key={index}>{children()}</blockquote>;
      case 'horizontalRule':
        return <hr key={index} />;
      default:
        return null;
    }
  };

  return <div className="realm-wiki-text">{props.doc.content.map(renderBlock)}</div>;
}
