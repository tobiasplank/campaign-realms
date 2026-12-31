/**
 * A name or text of a part in the editor of drawn maps (plan
 * 20261227_plan_map_drawing_together.md): one step for undo when the field is
 * left, not one for every letter. What others store meanwhile never replaces
 * what is being typed.
 */
import { useEffect, useState, type KeyboardEvent } from 'react';

interface TypedText {
  value: string;
  onChange: (text: string) => void;
  /** For the element around the field */
  leave: { onBlur: () => void; onKeyDown: (event: KeyboardEvent) => void };
}

/** `accepts`: a text that may be stored; any other gives way to the stored one. `onTyping` hears of every key while there is something to store. */
export function useTypedText(stored: string, accepts: (text: string) => boolean, onStore: (text: string) => void, onTyping: (typing: boolean) => void): TypedText {
  /** Null while nothing is typed */
  const [draft, setDraft] = useState<string | null>(null);
  const typed = draft !== null && accepts(draft.trim()) && draft.trim() !== stored;
  useEffect(() => {
    onTyping(typed);
    return () => onTyping(false);
  }, [typed, draft, onTyping]);
  const store = () => {
    if (typed) onStore(draft);
    setDraft(null);
  };
  return { value: draft ?? stored, onChange: setDraft, leave: { onBlur: store, onKeyDown: (event) => event.key === 'Enter' && store() } };
}
