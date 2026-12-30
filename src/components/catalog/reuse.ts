/**
 * What copying an entry into another campaign and transferring corrections
 * between its copies share (plan sections 7.3 and 7.7, phase 11c). Only the
 * creator's own copies take part.
 */
import { useCallback, useEffect, useRef } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import type { Identity } from '../../lib/crypto/identity';
import { ContentRequestError, ContentSaveError } from '../../lib/campaignContent/client';
import { loadCampaignLibrary, type CampaignLibrary } from '../../lib/campaignContent/library';
import type { CatalogEntry } from '../../lib/catalog/model';
import type { CampaignSource } from '../../lib/catalog/sync';
import { formatMessage } from '../../lib/ui/format';
import '../../i18n/parts/library';

export interface ReuseProps {
  dictionary: TranslationDictionary;
  identity: Identity;
  /** The entry's name */
  name: string;
  sources: Map<string, CampaignSource>;
  own: readonly CatalogEntry[];
  campaignTitles: Map<string, string>;
  /** Called after content was saved, so the catalog syncs again */
  onChanged: () => void;
  onClose: () => void;
}

/** Libraries are opened once per campaign while a window is open; a new sync means new revisions */
export function useLibraries(sources: Map<string, CampaignSource>, identity: Identity): (campaignId: string) => Promise<CampaignLibrary> {
  const opened = useRef(new Map<string, Promise<CampaignLibrary>>());
  useEffect(() => {
    const libraries = opened.current;
    return () => libraries.clear();
  }, [sources]);
  return useCallback(
    (campaignId) => {
      const cached = opened.current.get(campaignId);
      if (cached) return cached;
      const keys = sources.get(campaignId)?.keys;
      const loading = keys ? loadCampaignLibrary(campaignId, keys, identity) : Promise.reject(new Error('campaign keys missing'));
      loading.catch(() => opened.current.delete(campaignId));
      opened.current.set(campaignId, loading);
      return loading;
    },
    [sources, identity],
  );
}

export const versionLabel = (member: CatalogEntry, campaignTitles: Map<string, string>, dictionary: TranslationDictionary) =>
  `${campaignTitles.get(member.campaignId) ?? ''}, ${formatMessage(dictionary.catalog.detail.revision, { revision: member.revision })}`;

export function failureText(err: unknown, campaign: string, dictionary: TranslationDictionary): string {
  const t = dictionary.catalog.reuse;
  let reason = t.reasons.failed;
  if (err instanceof ContentSaveError && err.code === 'invalid-payload') reason = t.reasons.invalid;
  else if (err instanceof ContentRequestError) reason = err.status === 409 ? t.reasons.conflict : err.status === 413 ? t.reasons.quota : err.message || t.reasons.failed;
  return formatMessage(t.resultFailed, { campaign, reason });
}
