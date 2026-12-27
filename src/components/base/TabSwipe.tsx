/**
 * Swiping between tabs on phones: watches one finger in `area` and shows in
 * the middle of the screen which tab it leads to; letting go opens it, pulling
 * back leaves everything as it is. The way per tab stands in lib/ui/swipe.ts.
 * The parts of the area that scroll keep their gestures (`.realm-swipe-area`).
 * Only an addition for fingers: the tab bar stays the way for keyboards and
 * screen readers.
 */
import { useEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { hasOwnGesture, startsAtEdge, swipeDirection, swipeTarget } from '../../lib/ui/swipe';
import Icon from './Icon';
import type { TabItem } from './Tabs';
import '../../styles/sheet-phone.css';

/** Same width as `.realm-swipe-area` */
const PHONE = '(max-width: 39.9375rem)';

interface TabSwipeProps<T extends string> {
  area: RefObject<HTMLElement | null>;
  tabs: readonly TabItem<T>[];
  value: T;
  onChange: (id: T) => void;
}

export default function TabSwipe<T extends string>({ area, tabs, value, onChange }: TabSwipeProps<T>) {
  const [target, setTarget] = useState<T | null>(null);
  const latest = useRef({ tabs, value, onChange });
  useEffect(() => {
    latest.current = { tabs, value, onChange };
  });

  useEffect(() => {
    const box = area.current;
    if (!box) return;
    let finger: { id: number; x: number; y: number; at: number; sideways: boolean } | null = null;
    let shown: T | null = null;
    const show = (next: T | null) => {
      if (next === shown) return;
      shown = next;
      setTarget(next);
    };
    const stop = () => {
      finger = null;
      show(null);
    };
    const down = (event: PointerEvent) => {
      // A second finger zooms
      if (event.pointerType !== 'touch' || !event.isPrimary) return stop();
      if (!window.matchMedia(PHONE).matches || startsAtEdge(event.clientX, window.innerWidth)) return;
      if (!(event.target instanceof Element) || hasOwnGesture(event.target, box)) return;
      finger = { id: event.pointerId, x: event.clientX, y: event.clientY, at: event.timeStamp, sideways: false };
    };
    const move = (event: PointerEvent) => {
      if (finger?.id !== event.pointerId) return;
      const dx = event.clientX - finger.x;
      if (!finger.sideways) {
        const direction = swipeDirection(dx, event.clientY - finger.y);
        if (direction === 'none') return;
        if (direction === 'other') return stop();
        finger.sideways = true;
        box.setPointerCapture(event.pointerId);
      }
      const open = latest.current.tabs.filter((tab) => !tab.disabled).map((tab) => tab.id);
      show(swipeTarget(open, latest.current.value, dx, event.clientY - finger.y, window.innerWidth, event.timeStamp - finger.at));
    };
    const up = (event: PointerEvent) => {
      if (finger?.id !== event.pointerId) return;
      // What was shown last counts, never a tab nobody saw
      const chosen = shown;
      stop();
      if (chosen !== null) latest.current.onChange(chosen);
    };
    const controller = new AbortController();
    const { signal } = controller;
    box.addEventListener('pointerdown', down, { signal });
    box.addEventListener('pointermove', move, { signal });
    box.addEventListener('pointerup', up, { signal });
    box.addEventListener('pointercancel', stop, { signal });
    return () => controller.abort();
  }, [area]);

  const item = target === null ? undefined : tabs.find((tab) => tab.id === target);
  if (!item) return null;
  const forward = tabs.indexOf(item) > tabs.findIndex((tab) => tab.id === value);
  return createPortal(
    <div className="realm-swipe-hint" aria-hidden="true" data-forward={forward}>
      <span key={item.id} className="realm-swipe-hint__tab">
        {item.icon && <Icon name={item.icon} className="realm-swipe-hint__icon" />}
        <span className="realm-swipe-hint__name">{item.label}</span>
      </span>
      <span className="realm-swipe-hint__dots">
        {tabs.map((tab) => (
          <span key={tab.id} data-state={tab.id === target ? 'target' : tab.id === value ? 'here' : undefined} />
        ))}
      </span>
    </div>,
    document.body,
  );
}
