/**
 * The veil over a secret passage or image (wiki, mentions, quests,
 * documents). Shown only by components that bring `writing.css`: the
 * character sheet loads it later, with the documents.
 */
import { useEffect, useRef, useState } from 'react';
import { veilVariant } from '../../lib/wiki/doc';
import Bubble from '../base/Bubble';

/** Placeholder of a passage the reader can't open: the veil. It flows only while on screen. */
export default function Veil({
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
