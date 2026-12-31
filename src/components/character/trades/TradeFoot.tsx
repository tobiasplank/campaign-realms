/** The buttons of a step in the window of gifts and trades: they stand in its foot, however long the step is */
import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export const TradeFootContext = createContext<HTMLElement | null>(null);

export default function TradeFoot({ children }: { children: ReactNode }) {
  const place = useContext(TradeFootContext);
  return place && createPortal(children, place);
}
