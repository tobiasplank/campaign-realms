/**
 * What every campaign page carries besides its own content: the DM roles'
 * work in the background, the keys members hand on to newcomers, the names of
 * own characters in the menu, the dice, the running fight, the rest of the
 * group and the dialogs that end a session and invite members. All of it loads after the page (fix plan
 * documentation/20261223_audit_2a_fixplan.md, S8): the work and the fight once
 * the page has nothing else to do, the dialogs when they are opened.
 */
import { later } from '../../base/Later';
import type { InviteCoverData } from '../invites/InviteCover';
import type { Locale } from '../../../i18n';
import { OPEN_INVITES_EVENT, OPEN_SESSION_END_EVENT, SHOW_PICTURE_EVENT } from '../../../lib/ui/campaignEvents';
import type { CampaignModules } from '../../../types/database.types';

const DmWork = later(() => import('./DmWork'), { start: 'idle' });
const ChestKeys = later(() => import('../distribution/ChestKeys'), { start: 'idle' });
const UnreadDocuments = later(() => import('../../documents/UnreadDocuments'), { start: 'idle' });
const OwnCharacters = later(() => import('./OwnCharacters'), { start: 'idle' });
const GroupRest = later(() => import('../../rests/GroupRest'), { start: 'idle' });
const FightPill = later(() => import('../../encounters/FightPill'), { start: 'idle' });
const TablePill = later(() => import('../../presentation/TablePill'), { start: 'idle' });
const ShowPicture = later(() => import('../../presentation/ShowPicture'), { start: 'event', event: SHOW_PICTURE_EVENT });
const Dice = later(() => import('../../play/RollLogButton'), { start: 'idle' });
const MenuNames = later(() => import('./MenuNames'), { start: 'idle' });
const SessionEndDialog = later(() => import('./SessionEndDialog'), { start: 'event', event: OPEN_SESSION_END_EVENT });
const CampaignInviteModal = later(() => import('../invites/CampaignInviteModal'), { start: 'event', event: OPEN_INVITES_EVENT });

interface Props {
  lang: Locale;
  userId: string;
  campaignId: string;
  isDm: boolean;
  modules: CampaignModules;
  /** Players enter experience points themselves (campaign rule) */
  playersEnterXp?: boolean;
  /** The fight page, where the pill leads; missing on the fight's own pages */
  fightHref?: string;
  /** Where the hint leads that something lies on the table; missing on that page and without the module */
  tableHref?: string;
  /** Players: the documents they wrote, which are never new to them */
  ownDocuments?: readonly string[];
  /** Own characters of the campaign, and whether an edit (`waits`), changed values (`changes`) or asked rolls (`rolls`) of a DM role wait for them */
  ownCharacters?: readonly { id: string; publicId: string; waits: boolean; changes: boolean; rolls: boolean }[];
  /** Members who may invite: what the invite shows */
  invite?: { title: string; cover: InviteCoverData; canInviteDms: boolean };
}

/** The same list on every render */
const NOBODY: NonNullable<Props['ownCharacters']> = [];

export default function WorkspaceParts({ lang, userId, campaignId, isDm, modules, playersEnterXp, fightHref, tableHref, ownDocuments, ownCharacters, invite }: Props) {
  const own = { lang, userId, campaignId };
  return (
    <>
      {isDm && (
        <>
          <DmWork {...own} modules={modules} playersEnterXp={playersEnterXp} />
          {modules.presentation && <ShowPicture {...own} />}
          <SessionEndDialog {...own} encounters={modules.encounters} />
        </>
      )}
      <ChestKeys userId={userId} campaignId={campaignId} isDm={isDm} />
      {ownCharacters && ownCharacters.length > 0 && <OwnCharacters {...own} characters={ownCharacters} fights={modules.encounters} />}
      <GroupRest {...own} isDm={isDm} own={ownCharacters ?? NOBODY} fights={modules.encounters} />
      <Dice userId={userId} lang={lang} general />
      {ownCharacters && ownCharacters.length > 0 && <MenuNames userId={userId} campaignId={campaignId} />}
      {fightHref && <FightPill {...own} fightHref={fightHref} />}
      {tableHref && !isDm && <TablePill {...own} tableHref={tableHref} />}
      {ownDocuments && <UnreadDocuments campaignId={campaignId} own={ownDocuments} />}
      {invite && <CampaignInviteModal campaignId={campaignId} lang={lang} {...invite} />}
    </>
  );
}
