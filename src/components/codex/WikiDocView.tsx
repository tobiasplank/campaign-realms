/**
 * Renders a parsed wiki document (src/lib/wiki/doc.ts) as React elements;
 * no HTML string is ever built. Wiki links open the linked entry when the
 * reader can see it and stay plain text otherwise.
 */
import { Fragment, type ReactNode } from 'react';
import { docHeadings, safeHref, type WikiDoc, type WikiMark, type WikiNode } from '../../lib/wiki/doc';
import DocTable from '../base/DocTable';
import Icon from '../base/Icon';
import { formatMessage } from '../../lib/ui/format';
import Veil from './Veil';
import '../../styles/writing.css';

export interface WikiDocViewProps {
  doc: WikiDoc;
  /** Target of a wiki link the reader can see, or null */
  linkTarget: (id: string) => { href: string; title: string } | null;
  onOpen: (href: string) => void;
  /** Tooltip of a secret passage (DM roles: who sees it); without it the passage is only styled */
  secretTitle?: (audience: string) => string;
  /** Accessible name of a veil */
  veilLabel: string;
  /** What the DM wrote on a veil, as a line below the text: "Hidden: “{hint}”" */
  veilNote: string;
}

/** What stands below a piece of text about its passages: who reads them, and what a veil says */
function notesOf(node: WikiNode, props: Pick<WikiDocViewProps, 'secretTitle' | 'veilNote'>, found = new Map<string, 'eye' | 'eye-off'>()): Map<string, 'eye' | 'eye-off'> {
  if (node.type === 'veil' && node.attrs?.hint) found.set(formatMessage(props.veilNote, { hint: node.attrs.hint }), 'eye-off');
  for (const mark of node.marks ?? []) if (mark.type === 'secret' && mark.attrs?.audience && props.secretTitle) found.set(props.secretTitle(mark.attrs.audience), 'eye');
  for (const child of node.content ?? []) notesOf(child, props, found);
  return found;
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
    case 'secret':
      return (
        <span key={key} className="realm-wiki-secret" data-veil={mark.attrs?.veil} title={props.secretTitle && mark.attrs?.audience ? props.secretTitle(mark.attrs.audience) : undefined}>
          {children}
        </span>
      );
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
  if (node.type === 'veil') return <Veil key={index} size={node.attrs?.size ?? 1} block={false} seed={node.attrs?.id} hint={node.attrs?.hint} noted label={props.veilLabel} />;
  let element: ReactNode = node.text ?? '';
  // Links outermost, so bold text inside a link stays one link
  const weight = (type: string) => (type === 'secret' ? 2 : type === 'link' || type === 'wikiLink' ? 1 : 0);
  const marks = [...(node.marks ?? [])].sort((a, b) => weight(a.type) - weight(b.type));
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
      case 'table':
        return <DocTable key={index} node={node} renderBlock={renderBlock} />;
      case 'veilBlock':
        return <Veil key={index} size={node.attrs?.size ?? 1} block seed={node.attrs?.id} hint={node.attrs?.hint} label={props.veilLabel} />;
      default:
        return null;
    }
  };

  const notes = props.doc.content.map((node) => notesOf(node, props));
  const same = (index: number) => index + 1 < notes.length && [...notes[index].keys()].join() === [...notes[index + 1].keys()].join();
  return (
    <div className="realm-wiki-text realm-wiki-text--story">
      {props.doc.content.map((node, index) => (
        <Fragment key={index}>
          {renderBlock(node, index)}
          {/* Pieces that go together share one line, below the last */}
          {!same(index) &&
            [...notes[index]].map(([text, icon]) => (
              <p key={text} className="realm-wiki-note">
                <Icon name={icon} />
                {text}
              </p>
            ))}
        </Fragment>
      ))}
    </div>
  );
}
