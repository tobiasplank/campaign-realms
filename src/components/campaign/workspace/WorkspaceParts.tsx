/**
 * What every campaign page carries besides its own content: the work in the
 * background (WorkspaceWork.tsx) and the dialogs that show a picture, end a
 * session and invite members. All of it loads after the page (fix plan
 * documentation/20261223_audit_2a_fixplan.md, S8): the work once the page has
 * nothing else to do, the dialogs when they are opened. Those listen from the
 * start, so they stay here.
 */
import { later } from '../../base/Later';
import type { InviteCoverData } from '../invites/InviteCover';
import { OPEN_INVITES_EVENT, OPEN_SESSION_END_EVENT, SHOW_PICTURE_EVENT } from '../../../lib/ui/campaignEvents';
import type { WorkProps } from './WorkspaceWork';

const WorkspaceWork = later(() => import('./WorkspaceWork'), { start: 'idle' });
const ShowPicture = later(() => import('../../presentation/ShowPicture'), { start: 'event', event: SHOW_PICTURE_EVENT });
const SessionEndDialog = later(() => import('./SessionEndDialog'), { start: 'event', event: OPEN_SESSION_END_EVENT });
const CampaignInviteModal = later(() => import('../invites/CampaignInviteModal'), { start: 'event', event: OPEN_INVITES_EVENT });

interface Props extends WorkProps {
  /** Members who may invite: what the invite shows */
  invite?: { title: string; cover: InviteCoverData; canInviteDms: boolean };
}

export default function WorkspaceParts({ invite, ...work }: Props) {
  const { lang, userId, campaignId, isDm, modules } = work;
  const own = { lang, userId, campaignId };
  return (
    <>
      <WorkspaceWork {...work} />
      {isDm && modules.presentation && <ShowPicture {...own} />}
      {isDm && <SessionEndDialog {...own} encounters={modules.encounters} />}
      {invite && <CampaignInviteModal campaignId={campaignId} lang={lang} {...invite} />}
    </>
  );
}
