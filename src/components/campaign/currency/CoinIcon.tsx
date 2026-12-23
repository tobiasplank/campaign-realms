/**
 * Icon of a coin: a built-in icon in its metal tone, or the DM's own image
 * (encrypted, decrypted in the browser).
 */
import { useEffect, useState } from 'react';
import Icon from '../../base/Icon';
import type { CoinIcon as CoinIconValue } from '../../../lib/campaign/currency';
import { loadCoinImageUrl } from '../../../lib/campaign/currencyStore';
import '../../../styles/play.css';

interface CoinIconProps {
  icon: CoinIconValue;
  /** Accessible name; decorative when missing */
  label?: string;
  className?: string;
}

export default function CoinIcon({ icon, label, className = '' }: CoinIconProps) {
  const [url, setUrl] = useState<string | null>(null);
  const image = icon.kind === 'image' ? icon : null;

  useEffect(() => {
    if (!image) return;
    let active = true;
    void loadCoinImageUrl(image).then((loaded) => active && setUrl(loaded));
    return () => {
      active = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only when the stored image changes, not with every new props object
  }, [image?.path, image?.key]);

  if (icon.kind === 'set') {
    return (
      <span className={`inline-flex realm-coin--${icon.tone} ${className}`} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
        <Icon name={icon.name} />
      </span>
    );
  }
  if (!url) {
    return (
      <span className={`inline-flex realm-coin--neutral ${className}`} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
        <Icon name="coins" />
      </span>
    );
  }
  return <img src={url} alt={label ?? ''} className={`realm-coin-image ${className}`} />;
}
