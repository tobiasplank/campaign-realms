/**
 * The empty stage of a list that is read with keys of the campaign. While the
 * member lacks one of them (`needs`), nobody knows whether the list is empty,
 * so it says that the key is missing instead of "nothing there yet" and
 * offers nothing to add. Rows that are there but don't open are named as
 * well; with the key there, adding goes on. `KeyNotice` above the page says why. Lists read without these keys (invites, sessions,
 * the private journal) use `EmptyArt` itself.
 */
import { useSyncExternalStore, type ComponentProps, type ReactNode } from 'react';
import EmptyArt from '../../base/EmptyArt';
import { getTranslations } from '../../../i18n';
import '../../../i18n/parts/identity';
import { pageLocale } from '../../../i18n/load';
import { hasUnreadRows, missingKeys, onMissingKeys } from '../../../lib/campaign/missingKeys';
import type { CampaignContentKind, CampaignKeyKind } from '../../../types/database.types';

/** Without `needs`: rows for all members and rows for DM roles; players only ever lack the first */
type KeyEmptyProps = Omit<Extract<ComponentProps<typeof EmptyArt>, { size: 'stage' }>, 'action'> & {
  /** `first`: nothing is there yet. With rows that don't open, the new one would not be the first. */
  action?: ReactNode | ((first: boolean) => ReactNode);
  needs?: CampaignKeyKind;
  /** What the list shows: with rows of these kinds that don't open it is not empty */
  rows: readonly CampaignContentKind[];
};

export default function KeyEmpty({ needs, rows, action, ...stage }: KeyEmptyProps) {
  const missing = useSyncExternalStore(onMissingKeys, () => (missingKeys(needs) ? 'missing' : hasUnreadRows(rows) ? 'unreadable' : null), () => null);
  const button = typeof action === 'function' ? action(!missing) : action;
  if (!missing) return <EmptyArt {...stage} action={button} />;
  const t = getTranslations(pageLocale()).campaignKeys.status;
  return (
    <EmptyArt {...stage} title={t[missing]} action={missing === 'unreadable' ? button : undefined}>
      {missing === 'unreadable' ? t.unreadableText : null}
    </EmptyArt>
  );
}
