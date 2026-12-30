/**
 * What the pages of a campaign watch for the reader's own characters: edits
 * and values of DM roles, rolls they ask for, offers of other members. One
 * file, so that pages carry a single address for them (WorkspaceParts.tsx).
 */
import { later } from '../../base/Later';
import type { Locale } from '../../../i18n';

const OwnEdits = later(() => import('./OwnEdits'));
const OwnValues = later(() => import('./OwnValues'));
const OwnRolls = later(() => import('./OwnRolls'));
const OwnOffers = later(() => import('./OwnOffers'));

interface OwnCharactersProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  characters: readonly { id: string; publicId: string; waits: boolean; changes: boolean; rolls: boolean }[];
  /** The campaign has encounters */
  fights: boolean;
}

export default function OwnCharacters({ fights, ...own }: OwnCharactersProps) {
  const { characters, ...page } = own;
  return (
    <>
      <OwnEdits {...own} />
      <OwnValues {...own} fights={fights} />
      <OwnRolls {...own} fights={fights} />
      <OwnOffers {...page} named={characters.length > 1} />
    </>
  );
}
