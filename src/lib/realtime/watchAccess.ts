/**
 * Watches whether the reader of a page may still read what it shows
 * (access.ts). It keeps the campaign's stream open by itself, so it works on
 * every page, whatever else is on it.
 */
import type { CampaignRole } from '../../types/database.types';
import { isObject } from '../validate';
import { toCampaignRole } from '../campaign/roles';
import { givesUpAccess, REVOKED_EVENT, ROLE_EVENT, showsTooMuch } from './access';
import { subscribeRealtime } from './client';

/** Calls `lost` once; returns what ends the watch */
export function watchAccess(campaignId: string, shown: CampaignRole, lost: (reason: 'revoked' | 'role') => void): () => void {
  const detailOf = (event: Event) => (event instanceof CustomEvent && isObject(event.detail) && event.detail.campaign === campaignId ? event.detail : null);
  const end = (reason: 'revoked' | 'role') => {
    // The page that asked for it says so itself
    if (givesUpAccess()) return;
    stop();
    lost(reason);
  };
  const onRevoked = (event: Event) => {
    if (detailOf(event)) end('revoked');
  };
  const onRole = (event: Event) => {
    const now = toCampaignRole(detailOf(event)?.role);
    if (now && showsTooMuch(shown, now)) end('role');
  };
  window.addEventListener(REVOKED_EVENT, onRevoked);
  window.addEventListener(ROLE_EVENT, onRole);
  const unsubscribe = subscribeRealtime(campaignId, { tables: [], onChange: () => undefined });
  const stop = () => {
    window.removeEventListener(REVOKED_EVENT, onRevoked);
    window.removeEventListener(ROLE_EVENT, onRole);
    unsubscribe();
  };
  return stop;
}
