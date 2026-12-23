/**
 * Renders a planning document (lib/planning/doc.ts) as React elements; no
 * HTML string is ever built. Sections carry an anchor, a check box for play
 * ("done") and the entries that link to them; plan links jump to their
 * target.
 */
import { Fragment, type ReactNode } from 'react';
import Checkbox from '../base/Checkbox';
import DocTable from '../base/DocTable';
import { safeHref } from '../../lib/wiki/doc';
import { planNodeText, sectionAnchor, type PlanDoc, type PlanMark, type PlanNode } from '../../lib/planning/doc';
import type { Backlink } from '../../lib/planning/entry';
import '../../styles/writing.css';

export interface PlanDocViewProps {
  entryId: string;
  doc: PlanDoc;
  done: readonly string[];
  /** Checking sections off; absent for read-only views */
  onToggle?: (headingId: string, done: boolean) => void;
  /** Title of a link target, or null when it no longer exists */
  targetTitle: (entry: string, heading: string | null) => string | null;
  onNavigate: (entry: string, heading: string | null) => void;
  backlinks: ReadonlyMap<string, Backlink[]>;
  labels: { done: string; linkedFrom: string; missing: string };
}

function applyMark(mark: PlanMark, children: ReactNode, props: PlanDocViewProps, key: number): ReactNode {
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
    case 'planLink': {
      const entry = mark.attrs?.entry;
      const heading = mark.attrs?.heading ?? null;
      const title = entry ? props.targetTitle(entry, heading) : null;
      if (!entry || !title)
        return (
          <span key={key} className="realm-wiki-link--missing" title={props.labels.missing}>
            {children}
          </span>
        );
      return (
        <a
          key={key}
          className="realm-wiki-link"
          href={`#${heading ? sectionAnchor(entry, heading) : `plan-${entry.slice(-12)}`}`}
          title={title}
          onClick={(event) => {
            event.preventDefault();
            props.onNavigate(entry, heading);
          }}
        >
          {children}
        </a>
      );
    }
  }
}

function renderInline(node: PlanNode, index: number, props: PlanDocViewProps): ReactNode {
  if (node.type === 'hardBreak') return <br key={index} />;
  let element: ReactNode = node.text ?? '';
  const weight = (type: string) => (type === 'link' || type === 'planLink' ? 1 : 0);
  [...(node.marks ?? [])].sort((a, b) => weight(a.type) - weight(b.type)).forEach((mark, markIndex) => {
    element = applyMark(mark, element, props, markIndex);
  });
  return <Fragment key={index}>{element}</Fragment>;
}

function renderBlock(node: PlanNode, index: number, props: PlanDocViewProps): ReactNode {
  const inline = () => (node.content ?? []).map((child, childIndex) => renderInline(child, childIndex, props));
  const blocks = () => (node.content ?? []).map((child, childIndex) => renderBlock(child, childIndex, props));
  switch (node.type) {
    case 'paragraph':
      return <p key={index}>{inline()}</p>;
    case 'heading': {
      const level = Math.min(4, Math.max(1, node.attrs?.level ?? 2));
      const Tag = `h${level + 1}` as 'h2' | 'h3' | 'h4' | 'h5';
      const id = node.attrs?.id;
      const text = planNodeText(node).trim();
      if (!id || !text) return <Tag key={index}>{inline()}</Tag>;
      const isDone = props.done.includes(id);
      const linked = props.backlinks.get(`${props.entryId}#${id}`) ?? [];
      return (
        <div key={index} id={sectionAnchor(props.entryId, id)} className="realm-plan-section scroll-mt-24">
          <div className="flex items-start gap-2">
            {props.onToggle && (
              <span className="pt-0.5">
                <Checkbox checked={isDone} onChange={(checked) => props.onToggle!(id, checked)} label={`${props.labels.done}: ${text}`} hideLabel />
              </span>
            )}
                  <Tag className={isDone ? 'text-fg-muted line-through' : undefined}>{inline()}</Tag>
          </div>
          {linked.length > 0 && (
            <p className="text-2xs text-fg-muted">
              {props.labels.linkedFrom}{' '}
              {linked.map((link, linkIndex) => (
                <Fragment key={link.entryId}>
                  {linkIndex > 0 && ', '}
                  <button type="button" className="realm-details-link" onClick={() => props.onNavigate(link.entryId, null)}>
                    {link.title}
                  </button>
                </Fragment>
              ))}
            </p>
          )}
        </div>
      );
    }
    case 'bulletList':
      return <ul key={index}>{blocks()}</ul>;
    case 'orderedList':
      return (
        <ol key={index} start={node.attrs?.start}>
          {blocks()}
        </ol>
      );
    case 'listItem':
      return <li key={index}>{blocks()}</li>;
    case 'blockquote':
      return <blockquote key={index}>{blocks()}</blockquote>;
    case 'horizontalRule':
      return <hr key={index} />;
    case 'table':
      return <DocTable key={index} node={node} renderBlock={(child, childIndex) => renderBlock(child, childIndex, props)} />;
    default:
      return null;
  }
}

export default function PlanDocView(props: PlanDocViewProps) {
  return <div className="realm-wiki-text">{props.doc.content.map((node, index) => renderBlock(node, index, props))}</div>;
}
