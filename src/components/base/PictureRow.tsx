/**
 * PictureRow: a row of a painted list with a picture, a name and a line below
 * it (redesign, plan 20261230_plan_redesign_foundation.md). It is the `li` of
 * a list with the classes `realm-list-rule realm-picture-rows`; on a surface
 * the list stands in `realm-surface` or carries that class itself.
 *
 * With `href` or `onOpen` picture and words are one link or button; `end`
 * (a number, a menu, a button) stays outside of it.
 */
import type { MouseEvent, ReactNode } from 'react';

interface PictureRowProps {
  /** Marks the row, so the page can find it again (`data-row`) */
  id?: string;
  /** A PortraitImage or another picture with the class `realm-picture-rows__picture` */
  picture?: ReactNode;
  name: ReactNode;
  detail?: ReactNode;
  /** Before the picture, e.g. the place in the order of turns */
  lead?: ReactNode;
  end?: ReactNode;
  /** With `onOpen` as well the page may open it itself (openInside, src/lib/ui/openInside.ts) */
  href?: string;
  onOpen?: (event: MouseEvent<HTMLElement>) => void;
  /** Whose turn it is, or what is open beside the list: a golden ground */
  current?: boolean;
  /** The button folds something open below the list */
  expanded?: boolean;
}

export default function PictureRow({ id, picture, name, detail, lead, end, href, onOpen, current, expanded }: PictureRowProps) {
  const words = (
    <>
      {picture}
      <span className="min-w-0 flex-1">
        <span className="realm-picture-rows__name">{name}</span>
        {detail && <span className="realm-picture-rows__detail">{detail}</span>}
      </span>
    </>
  );
  return (
    <li data-row={id} aria-current={current ? 'true' : undefined}>
      {lead !== undefined && <span className="realm-picture-rows__lead">{lead}</span>}
      {href !== undefined ? (
        <a href={href} className="realm-picture-rows__link" onClick={onOpen}>{words}</a>
      ) : onOpen ? (
        <button type="button" className="realm-picture-rows__link" aria-expanded={expanded} onClick={onOpen}>{words}</button>
      ) : (
        <span className="realm-picture-rows__link">{words}</span>
      )}
      {end}
    </li>
  );
}
