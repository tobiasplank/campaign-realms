/**
 * Where the focus begins in the window of the rest: at its contents. The
 * window opens by itself, and the browser would mark the button that closes
 * it as if somebody had gone there with the keyboard.
 */
import { useEffect, useRef, type RefObject } from 'react';

/** `opened`: the dialog shows; another one begins anew */
export function useStartFocus<T extends HTMLElement>(opened = true): RefObject<T | null> {
  const start = useRef<T>(null);
  // Runs after the dialog's own effect, which opens it
  useEffect(() => start.current?.focus({ preventScroll: true }), [opened]);
  return start;
}
