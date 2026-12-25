/**
 * The empty stage of a list that is read with keys of the campaign. While the
 * member lacks one of them (`needs`), nobody knows whether the list is empty,
 * so it says that the key is missing instead of "nothing there yet" and
 * offers nothing to add. Rows that are there but don't open are named as
 * well; with the key there, adding goes on. `KeyNotice` above the page says why. Lists read without these keys (invites, sessions,
 * the private journal) use `EmptyArt` itself.
 */
import { useSyncExternalStore, type ComponentProps } from 'react';
import EmptyArt from '../../base/EmptyArt';
import { getTranslations } from '../../../i18n';
import '../../../i18n/parts/identity';
import { pageLocale } from '../../../i18n/load';
import { hasUnreadRows, missingKeys, onMissingKeys } from '../../../lib/campaign/missingKeys';
import type { CampaignContentKind, CampaignKeyKind } from '../../../types/database.types';

/** Without `needs`: rows for all members and rows for DM roles; players only ever lack the first */
type KeyEmptyProps = Extract<ComponentProps<typeof EmptyArt>, { size: 'stage' }> & {
  needs?: CampaignKeyKind;
  /** What the list shows: with rows of these kinds that don't open it is not empty */
  rows: readonly CampaignContentKind[];
};

export default function KeyEmpty({ needs, rows, ...stage }: KeyEmptyProps) {
  const missing = useSyncExternalStore(onMissingKeys, () => (missingKeys(needs) ? 'missing' : hasUnreadRows(rows) ? 'unreadable' : null), () => null);
  if (!missing) return <EmptyArt {...stage} />;
  const t = getTranslations(pageLocale()).campaignKeys.status;
  return (
    <EmptyArt {...stage} title={t[missing]} action={missing === 'unreadable' ? stage.action : undefined}>
      {missing === 'unreadable' ? t.unreadableText : null}
    </EmptyArt>
  );
}
