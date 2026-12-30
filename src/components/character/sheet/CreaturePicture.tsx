/** The small picture of an SRD creature in lists of companions, a paw while it has none */
import SrdAvatar from '../../base/SrdAvatar';
import type { SrdImage } from '../../../lib/srd/overrides';

export default function CreaturePicture({ image }: { image: SrdImage | null | undefined }) {
  return <SrdAvatar kind="monster" image={image} size="md" shape="square" fallback="paw-print" className="realm-picture-rows__picture" />;
}
