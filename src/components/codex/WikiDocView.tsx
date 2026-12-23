/**
 * Renders a parsed wiki document (src/lib/wiki/doc.ts) as React elements;
 * no HTML string is ever built. Wiki links open the linked entry when the
 * reader can see it and stay plain text otherwise.
 */
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { docHeadings, safeHref, veilVariant, type WikiDoc, type WikiMark, type WikiNode } from '../../lib/wiki/doc';
import Bubble from '../base/Bubble';
import DocTable from '../base/DocTable';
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
}

/** Placeholder of a passage the reader can't open: the veil. It flows only while on screen. */
export function Veil({
  size,
  block,
  label,
  seed,
  hint,
  fill = false,
}: {
  size: number;
  block: boolean;
  label: string;
  /** Id of the hidden passage or image; picks the palette */
  seed?: string;
  /** Text the DM wrote on the veil (tip or riddle); empty veils show none */
  hint?: string;
  /** Fills its box (gallery previews) */
  fill?: boolean;
}) {
  const ref = useRef<HTMLElement | null>(null);
  // One callback ref fits both the span and the div variant
  const setRef = (node: HTMLElement | null) => {
    ref.current = node;
  };
  const markRef = useRef<HTMLSpanElement>(null);
  const [active, setActive] = useState(false);
  const [bubble, setBubble] = useState<DOMRect | null>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => setActive(entry.isIntersecting));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  // The bubble belongs to one place on screen; scrolling hides it
  useEffect(() => {
    if (!bubble) return;
    const hide = () => setBubble(null);
    window.addEventListener('scroll', hide, true);
    return () => window.removeEventListener('scroll', hide, true);
  }, [bubble]);
  /** Shows the whole text above the veil when it is cut off */
  const show = () => {
    const mark = markRef.current;
    if (mark && ref.current && mark.scrollWidth > mark.clientWidth + 1) setBubble(ref.current.getBoundingClientRect());
  };
  const Tag = block ? 'div' : 'span';
  const shape = fill ? 'realm-veil--fill' : block ? `realm-veil--block realm-veil--size-${size}` : `realm-veil--inline realm-veil--size-${size}`;
  const cut = Boolean(hint) && !block && !fill;
  return (
    <Tag
      ref={setRef}
      className={`realm-veil realm-veil--v${veilVariant(seed)} ${shape} ${hint ? 'realm-veil--text' : 'realm-veil--empty'}`}
      data-active={active ? 'true' : 'false'}
      role="img"
      aria-label={hint ? `${label}: ${hint}` : label}
      {...(cut ? { tabIndex: 0, onMouseEnter: show, onMouseLeave: () => setBubble(null), onFocus: show, onBlur: () => setBubble(null) } : {})}
    >
      {hint && (
        <span ref={markRef} className="realm-veil__mark" aria-hidden="true">
          {hint}
        </span>
      )}
      {bubble && hint && <Bubble anchor={bubble}>{hint}</Bubble>}
    </Tag>
  );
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
  if (node.type === 'veil') return <Veil key={index} size={node.attrs?.size ?? 1} block={false} seed={node.attrs?.id} hint={node.attrs?.hint} label={props.veilLabel} />;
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

  return <div className="realm-wiki-text realm-wiki-text--story">{props.doc.content.map(renderBlock)}</div>;
}
