/**
 * The planning folder of the running session in the cockpit (phase P, DM
 * roles): entries with their sections to look up and check off during
 * play. Shows nothing while no session runs from a folder.
 */
import { useCallback, useEffect, useState } from 'react';
import Checkbox from '../../base/Checkbox';
import Icon from '../../base/Icon';
import { loadIdentityState, type Identity } from '../../../lib/crypto/identity';
import { ensureCampaignKeys, type CampaignKeys } from '../../../lib/campaign/keys';
import { ContentRequestError } from '../../../lib/campaignContent/client';
import { onIdentityUnlocked } from '../../../lib/realtime/events';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import { showToast } from '../../../lib/ui/toast';
import { planHeadings } from '../../../lib/planning/doc';
import { sortEntries, type PlanEntryPayload } from '../../../lib/planning/entry';
import { loadPlanning, savePlanEntry, type OpenPlanEntry, type OpenPlanFolder } from '../../../lib/planning/store';

interface CockpitPlanProps {
  userId: string;
  campaignId: string;
  planningHref: string;
  labels: { title: string; open: string; played: string; failed: string; empty: string };
}

const LIVE_TABLES = ['campaign_content', 'campaign_sessions'] as const;

export default function CockpitPlan({ userId, campaignId, planningHref, labels }: CockpitPlanProps) {
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [keys, setKeys] = useState<CampaignKeys | null>(null);
  const [folder, setFolder] = useState<OpenPlanFolder | null>(null);
  const [entries, setEntries] = useState<OpenPlanEntry[]>([]);

  const checkIdentity = useCallback(() => {
    void loadIdentityState(userId).then((state) => {
      if (state.state === 'unlocked') setIdentity(state.identity);
    });
  }, [userId]);
  useEffect(() => {
    checkIdentity();
    return onIdentityUnlocked(checkIdentity);
  }, [checkIdentity]);

  const reload = useCallback(async () => {
    if (!identity) return null;
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/sessions`, { headers: { Accept: 'application/json' } });
      const body = (await response.json().catch(() => null)) as { session?: { planFolderId?: string | null } | null } | null;
      const folderId = body?.session?.planFolderId ?? null;
      if (!folderId) {
        setFolder(null);
        setEntries([]);
        return null;
      }
      const campaignKeys = await ensureCampaignKeys(campaignId, identity);
      const planning = await loadPlanning(campaignId, campaignKeys, identity);
      const list = sortEntries(planning.entries.filter((entry) => entry.payload.folderId === folderId));
      setKeys(campaignKeys);
      setFolder(planning.folders.find((item) => item.id === folderId) ?? null);
      setEntries(list);
      return list;
    } catch (err) {
      console.error('[cockpit-plan] Loading the planning failed:', err);
      return null;
    }
  }, [campaignId, identity]);

  useEffect(() => {
    void reload();
  }, [reload]);
  useRealtime(campaignId, LIVE_TABLES, () => void reload(), { enabled: identity !== null, throttleMs: 1000 });

  const update = async (id: string, change: (payload: PlanEntryPayload) => PlanEntryPayload) => {
    if (!keys || !identity) return;
    const attempt = async (list: OpenPlanEntry[] | null) => {
      const current = list?.find((entry) => entry.id === id);
      if (!current) return;
      const saved = await savePlanEntry(campaignId, change(current.payload), current, keys, identity);
      setEntries((items) => items.map((entry) => (entry.id === id ? saved : entry)));
    };
    try {
      await attempt(entries);
    } catch (err) {
      try {
        if (err instanceof ContentRequestError && err.status === 409) return await attempt(await reload());
      } catch (retryErr) {
        console.error('[cockpit-plan] Saving after a reload failed:', retryErr);
      }
      console.error('[cockpit-plan] Saving failed:', err);
      showToast(labels.failed, 'danger');
    }
  };

  if (!folder) return null;

  return (
    <div className="space-y-2 border-b border-line-subtle p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-fg-secondary">
          <Icon name="list-checks" />
          <span className="truncate">{labels.title}</span>
        </span>
        <a className="realm-details-link shrink-0 text-2xs" href={`${planningHref}?folder=${folder.id}`}>
          {labels.open}
        </a>
      </div>
      <p className="truncate font-serif text-sm font-semibold text-heading">{folder.payload.title}</p>
      {entries.length === 0 ? (
        <p className="text-2xs text-fg-muted">{labels.empty}</p>
      ) : (
        <ul className="max-h-80 space-y-2 overflow-y-auto">
          {entries.map((entry) => {
            const headings = planHeadings(entry.payload.doc);
            return (
              <li key={entry.id} className="space-y-1">
                <Checkbox
                  checked={entry.payload.played}
                  onChange={(played) => void update(entry.id, (payload) => ({ ...payload, played }))}
                  label={entry.payload.title}
                  description={entry.payload.played ? labels.played : undefined}
                />
                {headings.length > 0 && !entry.payload.played && (
                  <ul className="space-y-1 pl-6">
                    {headings.map((heading) => (
                      <li key={heading.id}>
                        <Checkbox
                          checked={entry.payload.done.includes(heading.id)}
                          onChange={(done) =>
                            void update(entry.id, (payload) => ({ ...payload, done: done ? [...new Set([...payload.done, heading.id])] : payload.done.filter((item) => item !== heading.id) }))
                          }
                          label={heading.text}
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
