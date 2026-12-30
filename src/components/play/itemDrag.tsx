/**
 * Dragging items on the sheet (plan 06): what a drag carries, and the
 * portrait outside the inventory tab as a target for consumables. The
 * inventory tab knows how an item is used up and offers it while one is
 * dragged; the portrait in the sheet's head takes the drop. The button "Use"
 * and the portrait of the paper doll stay the ways without a drag.
 */
import { createContext, useContext, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { parseDraggedLine, type DraggedLine, type WornItem } from '../../lib/play/equipment';

/** Data type of a dragged inventory line */
export const DRAG_TYPE = 'application/x-realm-item';

export function readDragged(event: DragEvent): DraggedLine | null {
  try {
    const value: unknown = JSON.parse(event.dataTransfer.getData(DRAG_TYPE));
    return parseDraggedLine(value);
  } catch {
    return null;
  }
}

/** The running drag as the portrait sees it */
export interface PortraitOffer {
  /** Whether what is dragged can be used up */
  fits: boolean;
  onUse: (line: WornItem) => void;
}

const OfferContext = createContext<PortraitOffer | null>(null);
const SetOfferContext = createContext<((offer: PortraitOffer | null) => void) | null>(null);

/** Around the head and the tabs of a sheet; only the portrait renders again when a drag starts */
export function PortraitDropProvider({ children }: { children: ReactNode }) {
  const [offer, setOffer] = useState<PortraitOffer | null>(null);
  return (
    <SetOfferContext.Provider value={setOffer}>
      <OfferContext.Provider value={offer}>{children}</OfferContext.Provider>
    </SetOfferContext.Provider>
  );
}

/** Offers the dragged item to the portrait; `fits` is null while nothing is dragged */
export function useOfferToPortrait(fits: boolean | null, onUse: (line: WornItem) => void) {
  const setOffer = useContext(SetOfferContext);
  const latest = useRef(onUse);
  latest.current = onUse;
  useEffect(() => {
    if (!setOffer || fits === null) return;
    setOffer({ fits, onUse: (line) => latest.current(line) });
    return () => setOffer(null);
  }, [setOffer, fits]);
}

/** What the portrait needs to take a drop */
export function usePortraitDrop() {
  const offer = useContext(OfferContext);
  const [over, setOver] = useState(false);
  // A drag that ends elsewhere sends no leave event
  useEffect(() => {
    if (!offer) setOver(false);
  }, [offer]);
  return useMemo(
    () => (offer ? dropProps(offer, over, setOver) : {}),
    [offer, over],
  );
}

export const dropProps = (offer: PortraitOffer, over: boolean, setOver: (over: boolean) => void) => ({
  'data-fits': offer.fits ? 'yes' : 'no',
  'data-over': over || undefined,
  onDragOver: (event: DragEvent) => {
    if (!offer.fits) return;
    event.preventDefault();
    setOver(true);
  },
  onDragLeave: () => setOver(false),
  onDrop: (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    const line = offer.fits ? readDragged(event) : null;
    if (line) offer.onUse(line);
  },
});
