/**
 * The sign of a faction (plan 20261221_plan_next_stage/05_pursuits_and_factions.md,
 * phase 1): its picture or its symbol in a ring of its tone, both the same
 * size. Decorative where the faction's name stands beside it; on a
 * combatant's picture it carries the name for screen readers and on hover.
 */
import { useEffect, useState } from 'react';
import Icon from '../base/Icon';
import type { Faction } from '../../lib/encounters/factions';
import type { SlideImage } from '../../lib/encounters/slideImage';
import { loadWikiImageUrl } from '../../lib/wiki/images';
import '../../styles/factions.css';

interface FactionBadgeProps {
  faction: Pick<Faction, 'tone' | 'symbol' | 'image'> & { name?: string; showSymbol?: true };
  size?: 'sm' | 'lg';
  /** On the corner of a combatant's picture, with the faction's name */
  corner?: boolean;
}

/** Decrypted picture of a faction; null while it loads or can't be read */
function useSign(image: SlideImage | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    setUrl(null);
    if (!image) return;
    let active = true;
    void loadWikiImageUrl(image).then((loaded) => active && setUrl(loaded));
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only when the stored image changes, not with every new object
  }, [image?.path, image?.key]);
  return url;
}

export default function FactionBadge({ faction, size = 'sm', corner = false }: FactionBadgeProps) {
  const url = useSign(faction.showSymbol ? undefined : faction.image);
  return (
    <span className="realm-faction-badge" data-faction-tone={faction.tone} data-size={size} data-corner={corner ? 'true' : undefined} title={corner ? faction.name : undefined}>
      {url ? <img src={url} alt="" /> : <Icon name={faction.symbol} />}
      {corner && <span className="sr-only">{faction.name}</span>}
    </span>
  );
}
