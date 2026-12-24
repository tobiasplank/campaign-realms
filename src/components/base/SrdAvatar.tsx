/** EntityAvatar with the picture a platform admin gave an SRD entry, from the packs of its kind (src/lib/srd/useSrdPicture.ts) */
import type { ComponentProps } from 'react';
import type { SrdImage } from '../../lib/srd/overrides';
import type { PictureKind } from '../../lib/srd/pictureKinds';
import { useSrdPicture } from '../../lib/srd/useSrdPicture';
import EntityAvatar from './EntityAvatar';

interface SrdAvatarProps extends Omit<ComponentProps<typeof EntityAvatar>, 'src' | 'crop'> {
  kind: PictureKind;
  /** From `entryImage` */
  image: SrdImage | null | undefined;
}

export default function SrdAvatar({ kind, image, ...frame }: SrdAvatarProps) {
  return <EntityAvatar src={useSrdPicture(kind, image?.path)} crop={image?.crops?.avatar} {...frame} />;
}
