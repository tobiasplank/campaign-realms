/**
 * BottomSearch: a search above a list that stands within the thumb's reach on
 * phones (plan 20261229_plan_fight_field.md): fixed at the bottom of what
 * scrolls, away while reading on, back on the way up, and there as long as
 * someone types. Wider screens show the plain SearchField where it stands.
 *
 * It belongs directly into a `.realm-bottom-search-host`, which puts it last on
 * phones, so the end of the list is never behind it. Looks:
 * styles/bottom-search.css, imported by the styles of the area that uses it.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { scrollerOf } from '../../lib/ui/scroller';
import { afterScroll, atRest, coveredBelow, type ScrollAway } from '../../lib/ui/scrollAway';
import SearchField from './SearchField';

interface BottomSearchProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  clearLabel: string;
}

const isPhone = () => window.matchMedia('(max-width: 39.99rem)').matches;

export default function BottomSearch({ label, value, onChange, clearLabel }: BottomSearchProps) {
  const bar = useRef<HTMLDivElement>(null);
  const [away, setAway] = useState(false);
  const [typing, setTyping] = useState(false);
  const [covered, setCovered] = useState(0);

  useEffect(() => {
    // Which box scrolls depends on the page and on how much stands in it, so every box around the bar counts
    const boxes = new WeakMap<Element, ScrollAway>();
    const onScroll = ({ target }: Event) => {
      const box = target instanceof Document ? target.scrollingElement : target;
      if (!(box instanceof Element) || !bar.current || !box.contains(bar.current)) return;
      const top = Math.min(Math.max(0, box.scrollTop), box.scrollHeight - box.clientHeight);
      const next = afterScroll(boxes.get(box) ?? atRest(0), top);
      boxes.set(box, next);
      // Only in the middle of the list: whoever comes to it finds the search, and at its end it covers nothing
      const seen = box === document.scrollingElement ? { top: 0, bottom: window.innerHeight } : box.getBoundingClientRect();
      const list = bar.current.parentElement?.getBoundingClientRect();
      setAway(next.away && !!list && list.top < seen.top && list.bottom > seen.bottom);
    };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => document.removeEventListener('scroll', onScroll, { capture: true });
  }, []);

  // The keyboard lies over the page without making it smaller
  useEffect(() => {
    const seen = window.visualViewport;
    if (!typing || !seen) return;
    const measure = () => {
      if (!bar.current) return;
      const box = scrollerOf(bar.current);
      setCovered(coveredBelow(box === document.scrollingElement ? window.innerHeight : box.getBoundingClientRect().bottom, seen));
    };
    measure();
    seen.addEventListener('resize', measure);
    seen.addEventListener('scroll', measure);
    return () => {
      seen.removeEventListener('resize', measure);
      seen.removeEventListener('scroll', measure);
    };
  }, [typing]);

  const search = (next: string) => {
    onChange(next);
    // What was found starts at the top of the list, wherever the search was opened
    const host = bar.current?.parentElement;
    if (next.trim() !== '' && host && isPhone() && host.getBoundingClientRect().top < scrollerOf(host).getBoundingClientRect().top) host.scrollIntoView({ block: 'start' });
  };

  return (
    <div
      ref={bar}
      className="realm-bottom-search"
      data-away={away && !typing && value === ''}
      style={{ '--realm-covered': `${typing ? covered : 0}px` } as CSSProperties}
      onFocus={() => setTyping(true)}
      onBlur={() => setTyping(false)}
    >
      <SearchField label={label} hideLabel placeholder={label} value={value} onChange={search} clearLabel={clearLabel} />
    </div>
  );
}
