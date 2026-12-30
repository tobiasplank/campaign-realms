/**
 * The page of an NPC before its content is there: the way back and the bars
 * of head and sheet. The server renders it too, so the page never starts empty.
 */
import BackLink from '../../base/BackLink';
import { PlaceholderBar, PlaceholderRows } from '../../base/Placeholder';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/base';
import '../../../i18n/parts/npcs';
import { campaignPlayersPath } from '../../../lib/campaign/paths';

interface NpcBackLinkProps {
  lang: Locale;
  campaignPublicId: string;
}

export function NpcBackLink({ lang, campaignPublicId }: NpcBackLinkProps) {
  const dictionary = getTranslations(lang);
  return <BackLink labels={dictionary.ui} fallback={`${campaignPlayersPath(campaignPublicId)}?tab=npcs`} fallbackName={dictionary.npcs.dashboardHeading} />;
}

/** The whole page while keys and data are on their way */
export function NpcPageFallback(props: NpcBackLinkProps) {
  return (
    <div className="space-y-6">
      <NpcBackLink {...props} />
      <NpcPlaceholder />
    </div>
  );
}

/** The page in the size it will have */
export default function NpcPlaceholder() {
  return (
    <div className="space-y-6" aria-hidden="true">
      <div className="flex flex-wrap items-center gap-5 rounded-xl border border-line realm-surface p-6">
        <PlaceholderBar className="h-24 w-24 shrink-0" />
        <div className="min-w-0 flex-1 space-y-3">
          <PlaceholderBar className="h-6 w-1/2" />
          <PlaceholderBar className="h-3 w-1/2" />
        </div>
      </div>
      <div className="rounded-xl border border-line realm-surface p-5">
        <PlaceholderRows count={8} />
      </div>
    </div>
  );
}
