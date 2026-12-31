/**
 * The pictures of "Your content": an entry's (the one of its SRD original, or
 * the symbol of its kind), and a campaign's. The pictures of every kind are
 * asked for with the page, whatever it lists, so the requests never tell what
 * someone owns ([SEC-1]).
 */
import { entryArt } from '../../lib/art';
import type { CatalogGroup, CatalogKind } from '../../lib/catalog/model';
import type { CatalogCampaign } from '../../lib/catalog/sync';
import { artPicturePath, defaultPicturePath, isPictureKind, packKindOf, type ViewPackKind } from '../../lib/srd/pictureKinds';
import { useSrdPictures, useStoredPicture } from '../../lib/srd/useSrdPicture';
import Artwork from '../base/Artwork';
import { PictureOrIcon } from '../base/EntityAvatar';
import type { IconName } from '../base/Icon';
import '../../styles/catalog.css';

const KIND_ICONS: Record<CatalogKind, IconName> = {
  class: 'shield',
  subclass: 'layers',
  species: 'footprints',
  background: 'scroll-text',
  feat: 'star',
  spell: 'wand',
  item: 'package',
  language: 'globe',
  monster: 'skull',
  commoner: 'user',
  note: 'scroll-text',
};

export function useCatalogPictures(): void {
  useSrdPictures('item');
  useSrdPictures('spell');
  useSrdPictures('monster');
  useSrdPictures('option');
  useSrdPictures('art');
}

function placeOf({ srd }: CatalogGroup): { pack: ViewPackKind; path: string } | null {
  if (!srd) return null;
  if (isPictureKind(srd.kind)) {
    const pack = packKindOf(srd.kind);
    return pack === 'wide-large' ? null : { pack, path: defaultPicturePath(srd.kind, srd.slug) };
  }
  const art = srd.kind === 'class' || srd.kind === 'species' ? entryArt(srd.kind, `srd:${srd.kind}:${srd.slug}`) : null;
  return art && { pack: 'art', path: artPicturePath(art) };
}

export default function CatalogPicture({ group, large = false }: { group: CatalogGroup; large?: boolean }) {
  const place = placeOf(group);
  const { src } = useStoredPicture(place?.pack ?? null, place && { srd: place.path });
  return (
    <span className="realm-catalog-picture" data-large={large || undefined} data-symbol={!src || undefined} aria-hidden="true">
      <PictureOrIcon src={src} icon={KIND_ICONS[group.kind]} />
    </span>
  );
}

export function CampaignPicture({ picture }: { picture: CatalogCampaign['picture'] | undefined }) {
  if (!picture) return null;
  return (
    <span className="realm-catalog-campaign" aria-hidden="true">
      {'cover' in picture ? <img src={picture.cover} alt="" loading="lazy" decoding="async" /> : <Artwork id={picture.painting} sizes="(min-width: 64rem) 18rem, 5rem" />}
    </span>
  );
}
