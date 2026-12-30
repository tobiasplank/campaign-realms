/**
 * The work DM roles do in the background on every campaign page. One file, so
 * that pages carry a single address for it (WorkspaceParts.tsx).
 */
import { later } from '../../base/Later';
import type { Locale } from '../../../i18n';
import type { CampaignModules } from '../../../types/database.types';

const AudienceAutomat = later(() => import('./AudienceAutomat'));
const TransferAutomat = later(() => import('../distribution/TransferAutomat'));
const QuestAutomat = later(() => import('../../quests/QuestAutomat'));
const ShopAutomat = later(() => import('../../shops/ShopAutomat'));
const NpcPapers = later(() => import('../../documents/NpcPapers'));
const EventCopier = later(() => import('../../encounters/EventCopier'));

export default function DmWork({ modules, ...own }: { lang: Locale; userId: string; campaignId: string; modules: CampaignModules }) {
  const { userId, campaignId } = own;
  return (
    <>
      {modules.shops && <ShopAutomat {...own} />}
      <AudienceAutomat userId={userId} campaignId={campaignId} modules={modules} />
      <TransferAutomat {...own} />
      {modules.quests && <QuestAutomat {...own} />}
      {modules.handouts && <NpcPapers {...own} />}
      {modules.encounters && <EventCopier userId={userId} campaignId={campaignId} />}
    </>
  );
}
