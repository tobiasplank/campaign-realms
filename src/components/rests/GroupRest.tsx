/**
 * Watches the rests of the group on every page of the campaign and on the own
 * sheet: opens the window when a DM role prepares one or the time has passed,
 * or hints at it while the reader is at something else. Says on behalf of own
 * characters that their player is here and what the rest would bring them.
 * Waits until the vault is open in this tab; it never asks for it.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { later } from '../base/Later';
import { useDmAutomat } from '../campaign/workspace/useDmAutomat';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/rests';
import { closedOffers, rememberClosed } from '../../lib/campaign/closedOffers';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { fetchMemberships } from '../../lib/campaign/parties';
import type { Identity } from '../../lib/crypto/identity';
import { openRest, resting, type OpenRest } from '../../lib/rests/openRest';
import { rememberRest, wasShown } from '../../lib/rests/shown';
import { fetchRests } from '../../lib/rests/wire';
import { OPEN_REST_EVENT } from '../../lib/ui/campaignEvents';
import { setNeedsYou } from '../../lib/ui/needsYou';
import { isOccupied } from '../../lib/ui/occupied';
import { dismissToast, showLastingToast, showToast } from '../../lib/ui/toast';
import type { OwnCharacter } from './RestWindow';

const RestWindow = later(() => import('./RestWindow'));
const TABLES = ['campaign_rests', 'campaign_rest_characters'] as const;
/** What an older rest brought no longer opens by itself */
const NEWS_MS = 24 * 60 * 60 * 1000;
const TOPIC = 'rest';

interface GroupRestProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  isDm: boolean;
  own: readonly OwnCharacter[];
  fights: boolean;
  /** Stands on the page of the own sheet */
  onSheet?: boolean;
}

interface Known {
  keys: CampaignKeys;
  identity: Identity;
  open: OpenRest | null;
  last: OpenRest | null;
}

/** `id` null: a DM role is about to open one */
interface View {
  id: string | null;
  live: boolean;
  /** Opened here a moment ago: the answer that has it is on its way */
  fresh?: boolean;
}

export default function GroupRest({ lang, userId, campaignId, isDm, own, fights, onSheet = false }: GroupRestProps) {
  const t = getTranslations(lang).rests;
  const [known, setKnown] = useState<Known | null>(null);
  const [view, setView] = useState<View | null>(null);
  const viewed = useRef(view);
  viewed.current = view;
  /** The newest rests this page has reacted to */
  const met = useRef<{ open: string | null; last: string | null } | null>(null);
  const placed = useRef(new Set<string>());
  /** An answer that was asked for earlier never replaces a later one */
  const turn = useRef(0);

  const show = useCallback((next: View) => {
    dismissToast(TOPIC);
    setView(next);
  }, []);
  /** Opens the window, or hints while the reader is at something */
  const offer = useCallback(
    (next: View, text: string) => {
      if (isOccupied()) showLastingToast(text, { label: t.look, run: () => show(next) }, 'info', TOPIC);
      else show(next);
    },
    [t, show],
  );

  const load = useCallback(
    async (keys: CampaignKeys, identity: Identity) => {
      const mine = ++turn.current;
      const answer = await fetchRests(campaignId);
      const [open, last] = await Promise.all([answer.open && openRest(keys, identity, answer.open), answer.last && openRest(keys, identity, answer.last)]);
      const memberships = open?.plan.party && own.length > 0 ? await fetchMemberships(campaignId) : [];
      if (mine !== turn.current) return;
      setKnown({ keys, identity, open, last });
      if (viewed.current?.fresh && viewed.current.id === open?.id) setView({ id: open.id, live: true });
      const before = met.current;
      met.current = { open: open?.id ?? null, last: last?.id ?? null };

      const rests = (id: string) => !open?.plan.party || memberships.some(({ partyId, characterId, status }) => partyId === open.plan.party && characterId === id && status === 'active');
      const ownThere = open ? own.filter(({ id }) => rests(id)) : [];
      if (open && open.id !== before?.open && viewed.current?.id !== open.id) {
        if (ownThere.length > 0 && !closedOffers(userId).has(open.id)) offer({ id: open.id, live: true }, t.hint);
      }
      if (!open && before?.open && last?.id !== before.open) {
        dismissToast(TOPIC);
        if (viewed.current?.id === before.open) {
          setView(null);
          showToast(t.cancelled, 'info');
        }
      }
      if (last?.startedAt && last.id !== before?.last && viewed.current?.id !== last.id) {
        const present = resting(last).some(({ characterId }) => own.some(({ id }) => id === characterId));
        const live = before !== null;
        if (present && !wasShown(userId, last.id) && Date.now() - Date.parse(last.startedAt) < NEWS_MS) offer({ id: last.id, live }, t.doneHint);
        else dismissToast(TOPIC);
      }

      for (const { id } of ownThere) {
        const there = open?.characters.find(({ characterId }) => characterId === id);
        // A DM role who prepares the rest has nobody to wait for with an own character
        const where = isDm ? 'ready' : 'waiting';
        const mark = `${open?.id}|${id}|${isDm ? open?.terms : ''}`;
        const missing = !there || (there.place === 'added' && !there.gains) || (isDm && there.place === 'waiting');
        if (!open || !missing || placed.current.has(mark)) continue;
        placed.current.add(mark);
        void import('../../lib/rests/publish')
          .then(({ placeOwn }) => placeOwn({ campaignId, keys, identity }, open, id, where))
          .catch((err: unknown) => console.error('[rests] Saying that a player is here failed:', err));
      }
    },
    [campaignId, own, isDm, userId, offer, t],
  );
  useDmAutomat(userId, campaignId, TABLES, (keys, identity) => load(keys, identity), { throttleMs: 300, catchUp: true });

  useEffect(() => {
    if (!isDm) return;
    const open = () => show({ id: known?.open?.id ?? null, live: true });
    window.addEventListener(OPEN_REST_EVENT, open);
    return () => window.removeEventListener(OPEN_REST_EVENT, open);
  }, [isDm, known, show]);

  const open = known?.open ?? null;
  const waits = open !== null && view === null && (isDm || open.characters.some(({ characterId, place }) => place !== 'out' && own.some(({ id }) => id === characterId)));
  const openId = open?.id;
  useEffect(() => {
    setNeedsYou(TOPIC, waits && openId ? [{ key: `rest:${openId}`, icon: 'hourglass', text: isDm ? t.hintDm : t.hint, openLabel: t.open, open: () => show({ id: openId, live: true }) }] : []);
    return () => setNeedsYou(TOPIC, []);
  }, [waits, openId, isDm, t, show]);

  if (!known || !view) return null;
  const rest = view.id === null ? null : (known.open?.id === view.id ? known.open : known.last?.id === view.id ? known.last : null);
  if (view.id !== null && !rest && !view.fresh) return null;
  const close = () => {
    if (rest?.startedAt) rememberRest(userId, rest.id);
    else if (rest) rememberClosed(userId, rest.id);
    setView(null);
  };
  return (
    <RestWindow
      lang={lang}
      userId={userId}
      campaignId={campaignId}
      keys={known.keys}
      identity={known.identity}
      isDm={isDm}
      own={own}
      rest={rest}
      live={view.live}
      fights={fights}
      onSheet={onSheet}
      onOpened={(id) => setView({ id, live: true, fresh: true })}
      onReload={() => load(known.keys, known.identity).catch((err: unknown) => console.error('[rests] Loading the rest failed:', err))}
      onClose={close}
    />
  );
}
