/**
 * What every campaign page does once it has nothing else to do: the DM roles'
 * work, keys for newcomers, the names of own characters in the menu, the dice,
 * the running fight and the rest of the group. In one file, so that pages
 * carry a single address for all of it (WorkspaceParts.tsx).
 */
import { later } from '../../base/Later';
import type { Locale } from '../../../i18n';
import type { CampaignModules } from '../../../types/database.types';

const DmWork = later(() => import('./DmWork'));
const ChestKeys = later(() => import('../distribution/ChestKeys'));
const UnreadDocuments = later(() => import('../../documents/UnreadDocuments'));
const OwnCharacters = later(() => import('./OwnCharacters'));
const GroupRest = later(() => import('../../rests/GroupRest'));
const FightPill = later(() => import('../../encounters/FightPill'));
const TablePill = later(() => import('../../presentation/TablePill'));
const Dice = later(() => import('../../play/RollLogButton'));
const MenuNames = later(() => import('./MenuNames'));

export interface WorkProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  isDm: boolean;
  modules: CampaignModules;
  /** Has dice in the header: whoever plays or leads, not a guest who looks on */
  dice: boolean;
  /** Players enter experience points themselves (campaign rule) */
  playersEnterXp?: boolean;
  /** The page doesn't count itself what waits for DM roles */
  counts: boolean;
  /** The fight page, where the pill leads; missing on the fight's own pages */
  fightHref?: string;
  /** Where the hint leads that something lies on the table; missing on that page and without the module */
  tableHref?: string;
  /** Players: the documents they wrote, which are never new to them */
  ownDocuments?: readonly string[];
  /** Own characters of the campaign, and whether an edit (`waits`), changed values (`changes`) or asked rolls (`rolls`) of a DM role wait for them */
  ownCharacters?: readonly { id: string; publicId: string; waits: boolean; changes: boolean; rolls: boolean }[];
}

/** The same list on every render */
const NOBODY: NonNullable<WorkProps['ownCharacters']> = [];

export default function WorkspaceWork({ lang, userId, campaignId, isDm, modules, dice, playersEnterXp, counts, fightHref, tableHref, ownDocuments, ownCharacters }: WorkProps) {
  const own = { lang, userId, campaignId };
  return (
    <>
      {isDm && <DmWork {...own} modules={modules} playersEnterXp={playersEnterXp} counts={counts} />}
      <ChestKeys userId={userId} campaignId={campaignId} isDm={isDm} />
      {ownCharacters && ownCharacters.length > 0 && <OwnCharacters {...own} characters={ownCharacters} fights={modules.encounters} />}
      <GroupRest {...own} isDm={isDm} own={ownCharacters ?? NOBODY} fights={modules.encounters} />
      {dice && <Dice userId={userId} lang={lang} general />}
      {ownCharacters && ownCharacters.length > 0 && <MenuNames userId={userId} campaignId={campaignId} />}
      {fightHref && <FightPill {...own} fightHref={fightHref} />}
      {tableHref && !isDm && <TablePill {...own} tableHref={tableHref} />}
      {ownDocuments && <UnreadDocuments campaignId={campaignId} own={ownDocuments} />}
    </>
  );
}
