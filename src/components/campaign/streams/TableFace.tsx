/**
 * The picture beside a line of the table: the character's portrait, else the
 * member's profile picture, else the empty portrait (overviewPeople.ts).
 */
import PortraitImage from '../../character/PortraitImage';
import { faceOf, type OverviewPeople } from '../../../lib/campaign/overviewPeople';

interface Props {
  people: Pick<OverviewPeople, 'faces' | 'avatars'>;
  senderId: string;
  characterName?: string;
  className: string;
}

export default function TableFace({ people, senderId, characterName, className }: Props) {
  const face = faceOf(people.faces, senderId, characterName);
  const avatar = face ? undefined : people.avatars.get(senderId);
  return avatar ? <img src={avatar} alt="" className={`${className} object-cover`} /> : <PortraitImage portrait={face?.portrait ?? null} art={face?.art} alt="" className={className} />;
}
