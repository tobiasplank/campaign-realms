/**
 * The empty stage of a list that is read with keys of the campaign. While the
 * member lacks one of them (`needs`), nobody knows whether the list is empty,
 * so it says that the key is missing instead of "nothing there yet" and
 * offers nothing to add; `KeyNotice` above the page says why. Lists read without these keys (invites, sessions,
 * the private journal) use `EmptyArt` itself.
 */
import { useSyncExternalStore, type ComponentProps } from 'react';
import EmptyArt from '../../base/EmptyArt';
import { getTranslations } from '../../../i18n';
import '../../../i18n/parts/identity';
import { pageLocale } from '../../../i18n/load';
import { missingKeys, onMissingKeys } from '../../../lib/campaign/missingKeys';
import type { CampaignKeyKind } from '../../../types/database.types';

/** Without `needs`: rows for all members and rows for DM roles; players only ever lack the first */
type KeyEmptyProps = Extract<ComponentProps<typeof EmptyArt>, { size: 'stage' }> & { needs?: CampaignKeyKind };

export default function KeyEmpty({ needs, ...stage }: KeyEmptyProps) {
  const missing = useSyncExternalStore(onMissingKeys, () => missingKeys(needs), () => null);
  if (!missing) return <EmptyArt {...stage} />;
  const t = getTranslations(pageLocale()).campaignKeys.status;
  return (
    <EmptyArt {...stage} title={t.missing} action={undefined}>
      {null}
    </EmptyArt>
  );
}
