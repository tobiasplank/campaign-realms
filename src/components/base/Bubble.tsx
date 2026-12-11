/**
 * Bubble: a small speech bubble above an element, for text that doesn't
 * fit where it is (e.g. a cut-off veil text). Rendered into document.body,
 * so containers with overflow: hidden don't clip it. Purely visual: the
 * anchor keeps the full text in its accessible name.
 */
import { createPortal } from 'react-dom';

interface BubbleProps {
  /** Viewport rectangle of the element the bubble points at */
  anchor: DOMRect;
  children: string;
}

export default function Bubble({ anchor, children }: BubbleProps) {
  if (typeof document === 'undefined') return null;
  const left = Math.min(Math.max(anchor.left + anchor.width / 2, 16), window.innerWidth - 16);
  return createPortal(
    <span className="realm-bubble" role="presentation" aria-hidden="true" style={{ left, top: anchor.top }}>
      {children}
    </span>,
    document.body,
  );
}
