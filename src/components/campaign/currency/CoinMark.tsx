/** A painted coin in a row of a list, or the DM's own picture of it (redesign step 19) */
import type { Coin } from '../../../lib/campaign/currency';
import CoinIcon from './CoinIcon';
import '../../../styles/play.css';

export default function CoinMark({ coin }: { coin: Coin | null }) {
  if (coin?.icon.kind === 'image') return <CoinIcon icon={coin.icon} className="text-3xl" />;
  return (
    <span className="grid w-11 shrink-0 place-items-center" aria-hidden="true">
      <span className={`realm-coin-disc realm-coin--${coin?.icon.kind === 'set' ? coin.icon.tone : 'neutral'}`} />
    </span>
  );
}
