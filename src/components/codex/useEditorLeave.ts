/**
 * Leaving an editor of the wiki: "Cancel", the browser's back button, a link of
 * the page and the closing tab all ask first when something was changed
 * (`useUnsaved`). The editor has an address of its own, so going back is a step
 * of the browser; the page asks `guard` before it follows one (CodexApp.tsx).
 */
import { useEffect, useRef, useState, type RefObject } from 'react';
import { useUnsaved } from '../base/useUnsaved';

/** Whether the editor stays open although the browser went a step back */
export type EditorGuard = RefObject<(() => boolean) | null>;

/** `onLeave` leads back to where the editor was opened from, `cleanUp` runs before */
export function useEditorLeave(guard: EditorGuard, onLeave: () => void, closeLabel: string, cleanUp?: () => void) {
  const [form] = useState(() => ({}));
  const left = useRef(false);
  /** The browser is at the previous step already */
  const stepped = useRef(false);
  const unsaved = useUnsaved(
    form,
    () => {
      left.current = true;
      cleanUp?.();
      if (!stepped.current) onLeave();
    },
    closeLabel,
  );
  const { leave } = unsaved;
  useEffect(() => {
    guard.current = () => {
      if (left.current) return false;
      stepped.current = true;
      const stays = leave();
      stepped.current = false;
      return stays;
    };
    return () => {
      guard.current = null;
    };
  });
  return unsaved;
}
