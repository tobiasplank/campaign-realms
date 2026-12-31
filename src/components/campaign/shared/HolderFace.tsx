/**
 * The picture of whoever holds coins and items (redesign step 19): the
 * portrait of a character or NPC, a painted crate for the chest of a party.
 */
import Icon from '../../base/Icon';
import PortraitImage from '../../character/PortraitImage';
import type { CardSummary } from '../../../lib/campaign/characterCards';
import '../../../styles/campaign.css';

export type HolderPicture = Pick<CardSummary, 'portrait' | 'art'>;

interface HolderFaceProps {
  /** Id of a character or NPC, or `party:<id>` */
  holder: string;
  picture: HolderPicture | undefined;
  /** Beside a number instead of at the start of a row */
  small?: boolean;
}

export default function HolderFace({ holder, picture, small = false }: HolderFaceProps) {
  return (
    <span data-face={holder} className={small ? 'realm-holder-face realm-holder-face--small' : 'realm-holder-face'} aria-hidden="true">
      {holder.startsWith('party:') ? (
        <span className="realm-holder-face__chest">
          <Icon name="package" />
        </span>
      ) : (
        <PortraitImage portrait={picture?.portrait ?? null} art={picture?.art} alt="" className="realm-picture-rows__picture" />
      )}
    </span>
  );
}
