/**
 * CockpitWhereabouts: DM roles set where parties and characters are right in
 * the session cockpit (plan 20261220_plan_session_and_sheet_polish.md, 6.2).
 * A button opens an inline panel with the shared `WhereaboutsEditor`; keys
 * and the world graph load only once the panel opens, and saving stays on
 * the page (toast, no navigation).
 */
import { useCallback, useEffect, useId, useState } from 'react';
import Alert from '../../base/Alert';
import Icon from '../../base/Icon';
import WhereaboutsEditor from '../../world/WhereaboutsEditor';
import { useWorldGraph } from '../../world/useWorldGraph';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/campaign';
import '../../../i18n/parts/world';
import type { TranslationDictionary } from '../../../i18n/en';
import { loadIdentityState, type Identity } from '../../../lib/crypto/identity';
import { useCampaignKeys } from '../workspace/useCampaignKeys';
import { onIdentityUnlocked } from '../../../lib/realtime/events';

interface CockpitWhereaboutsProps {
  userId: string;
  campaignId: string;
  lang: Locale;
  /** On the campaign's overview: lines that say who is where, without a box of their own */
  page?: boolean;
}

type Access = { kind: 'idle' } | { kind: 'locked' } | { kind: 'failed' } | { kind: 'ready'; identity: Identity };

export default function CockpitWhereabouts({ userId, campaignId, lang, page = false }: CockpitWhereaboutsProps) {
  const dictionary = getTranslations(lang);
  const t = dictionary.world.whereabouts;
  const panelId = useId();
  const [open, setOpen] = useState(page);
  const [access, setAccess] = useState<Access>({ kind: 'idle' });

  const unlock = useCallback(async () => {
    try {
      const state = await loadIdentityState(userId);
      if (state.state !== 'unlocked') {
        setAccess({ kind: 'locked' });
        return;
      }
      setAccess({ kind: 'ready', identity: state.identity });
    } catch (err) {
      console.error('[world] Opening the whereabouts failed:', err);
      setAccess({ kind: 'failed' });
    }
  }, [userId]);

  // Keys load only once the panel is open; an unlock elsewhere on the page opens them then
  useEffect(() => {
    if (!open || access.kind === 'ready') return;
    void unlock();
    return onIdentityUnlocked(() => void unlock());
  }, [open, access.kind, unlock]);

  const content = (
    <>
      {access.kind === 'locked' && <p className={page ? 'px-4 py-3 text-fg-muted' : 'text-xs text-fg-muted'}>{t.locked}</p>}
      {access.kind === 'failed' && <Alert tone="danger">{t.loadFailed}</Alert>}
      {access.kind === 'ready' && <Panel campaignId={campaignId} lang={lang} dictionary={dictionary} identity={access.identity} rows={page} />}
    </>
  );
  if (page) return content;
  return (
    <div className="space-y-2">
      <button
        type="button"
        className="realm-surface flex w-full items-center gap-2 rounded-lg border border-line-subtle px-3 py-2 text-left text-xs font-medium text-fg-secondary transition hover:border-line-gold hover:text-fg"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name="map-pin" className="text-gold" />
        <span className="flex-1">{dictionary.dmWorkspace.sidebar.places}</span>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} />
      </button>
      {open && (
        <div id={panelId} className="rounded-lg border border-line-subtle bg-surface-sunken p-3">
          {content}
        </div>
      )}
    </div>
  );
}

function Panel({ campaignId, lang, dictionary, identity, rows }: { campaignId: string; lang: Locale; dictionary: TranslationDictionary; identity: Identity; rows: boolean }) {
  const { keys, failed } = useCampaignKeys(campaignId, identity);
  const world = useWorldGraph(campaignId, keys, identity, lang);
  if (failed) return <Alert tone="danger">{dictionary.world.whereabouts.loadFailed}</Alert>;
  return keys && <WhereaboutsEditor compact rows={rows} campaignId={campaignId} lang={lang} dictionary={dictionary} keys={keys} identity={identity} graph={world.graph} reloadGraph={world.reload} />;
}
