/**
 * What every campaign page carries besides its own content: the DM roles'
 * work in the background, the keys members hand on to newcomers, the pill of the running fight and the dialogs that
 * end a session and invite members. All of it loads after the page (fix plan
 * documentation/20261223_audit_2a_fixplan.md, S8): the work and the pill once
 * the page has nothing else to do, the dialogs when they are opened.
 */
import { later } from '../../base/Later';
import type { InviteCoverData } from '../invites/InviteCover';
import type { Locale } from '../../../i18n';
import { OPEN_INVITES_EVENT, OPEN_SESSION_END_EVENT, SHOW_PICTURE_EVENT } from '../../../lib/ui/campaignEvents';
import type { CampaignModules } from '../../../types/database.types';

const AudienceAutomat = later(() => import('./AudienceAutomat'), { start: 'idle' });
const TransferAutomat = later(() => import('../distribution/TransferAutomat'), { start: 'idle' });
const TrustedEntriesAutomat = later(() => import('./TrustedEntriesAutomat'), { start: 'idle' });
const ChestKeys = later(() => import('../distribution/ChestKeys'), { start: 'idle' });
const QuestAutomat = later(() => import('../../quests/QuestAutomat'), { start: 'idle' });
const ShopAutomat = later(() => import('../../shops/ShopAutomat'), { start: 'idle' });
const UnreadDocuments = later(() => import('../../documents/UnreadDocuments'), { start: 'idle' });
const NpcPapers = later(() => import('../../documents/NpcPapers'), { start: 'idle' });
const EventCopier = later(() => import('../../encounters/EventCopier'), { start: 'idle' });
const OwnEdits = later(() => import('./OwnEdits'), { start: 'idle' });
const FightPill = later(() => import('../../encounters/FightPill'), { start: 'idle' });
const TablePill = later(() => import('../../presentation/TablePill'), { start: 'idle' });
const ShowPicture = later(() => import('../../presentation/ShowPicture'), { start: 'event', event: SHOW_PICTURE_EVENT });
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
  /** Own characters of the campaign, and whether a change of a DM role waits for them */
  ownCharacters?: readonly { id: string; waits: boolean }[];
  /** Members who may invite: what the invite shows */
  invite?: { title: string; cover: InviteCoverData; canInviteDms: boolean };
}

export default function WorkspaceParts({ lang, userId, campaignId, isDm, modules, playersEnterXp, fightHref, tableHref, ownDocuments, ownCharacters, invite }: Props) {
  const own = { lang, userId, campaignId };
  return (
    <>
      {isDm && (
        <>
          {modules.shops && <ShopAutomat {...own} />}
          <AudienceAutomat userId={userId} campaignId={campaignId} modules={modules} />
          <TransferAutomat {...own} />
          {playersEnterXp && <TrustedEntriesAutomat userId={userId} campaignId={campaignId} />}
          {modules.quests && <QuestAutomat {...own} />}
          {modules.handouts && <NpcPapers {...own} />}
          {modules.presentation && <ShowPicture {...own} />}
          {modules.encounters && <EventCopier userId={userId} campaignId={campaignId} />}
          <SessionEndDialog {...own} encounters={modules.encounters} />
        </>
      )}
      <ChestKeys userId={userId} campaignId={campaignId} isDm={isDm} />
      {ownCharacters && ownCharacters.length > 0 && <OwnEdits {...own} characters={ownCharacters} />}
      {fightHref && <FightPill {...own} fightHref={fightHref} />}
      {tableHref && !isDm && <TablePill {...own} tableHref={tableHref} />}
      {ownDocuments && <UnreadDocuments campaignId={campaignId} own={ownDocuments} />}
      {invite && <CampaignInviteModal campaignId={campaignId} lang={lang} {...invite} />}
    </>
  );
}
