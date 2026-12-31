/**
 * SheetGrip: the painted angle at the top of a sheet that comes from the
 * bottom on phones. It says that the sheet can be swiped away
 * (src/lib/ui/sheetSwipe.ts), and a tap on it closes as well. On wide screens
 * it is not there, and the X (`realm-sheet-x`) closes.
 */
import { useEffect, useRef, type RefObject } from 'react';
import { swipeAway, type SwipedSheet } from '../../lib/ui/modal';

interface SheetGripProps {
  label: string;
  onClose: () => void;
}

export default function SheetGrip({ label, onClose }: SheetGripProps) {
  return <button type="button" data-sheet-head="" className="realm-sheet-grip" aria-label={label} onClick={onClose} />;
}

/** The swipe for a sheet that is no dialog (dialogs have it from `openModal`); `shown` changes when the sheet comes. Returns what asks before other ways out (`question` of modal.ts) */
export function useSheetSwipe(sheet: RefObject<HTMLElement | null>, onClose: () => void, shown: unknown): RefObject<SwipedSheet | null> {
  const close = useRef(onClose);
  close.current = onClose;
  const swiped = useRef<SwipedSheet | null>(null);
  useEffect(() => {
    swiped.current = sheet.current && swipeAway(sheet.current, false, () => close.current());
    return () => {
      swiped.current?.stop();
      swiped.current = null;
    };
  }, [sheet, shown]);
  return swiped;
}
