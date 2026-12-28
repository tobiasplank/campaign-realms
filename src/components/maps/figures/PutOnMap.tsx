/**
 * "Put on a map" for the page of a running fight (plan
 * 20261227_plan_map_figures.md, section 4.1), for DM roles. Stands only where
 * the campaign has a map. Load it with `later`: it brings the texts of figures.
 */
import { useEffect, useState } from 'react';
import Button from '../../base/Button';
import { later } from '../../base/Later';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/mapFigures';
import { fetchContentOutline } from '../../../lib/campaignContent/client';
import type { Identity } from '../../../lib/crypto/identity';

const PutOnMapDialog = later(() => import('./PutOnMapDialog'));

export interface PutOnMapProps {
  lang: Locale;
  campaignId: string;
  publicId: string;
  userId: string;
  identity: Identity;
}

export default function PutOnMap(props: PutOnMapProps) {
  const { lang, campaignId } = props;
  const [hasMaps, setHasMaps] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let active = true;
    fetchContentOutline(campaignId)
      .then((outline) => active && setHasMaps(outline.some(({ kind }) => kind === 'map')))
      .catch((err: unknown) => console.error('[maps] Asking for the maps of a campaign failed:', err instanceof Error ? err.name : 'unknown'));
    return () => {
      active = false;
    };
  }, [campaignId]);
  if (!hasMaps) return null;
  return (
    <>
      <Button variant="ghost" icon="map" onClick={() => setOpen(true)}>
        {getTranslations(lang).mapFigures.lineup.button}
      </Button>
      {open && <PutOnMapDialog {...props} onClose={() => setOpen(false)} />}
    </>
  );
}
