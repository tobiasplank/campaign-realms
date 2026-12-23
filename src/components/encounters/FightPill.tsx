/**
 * The running fight as a floating pill at the bottom of every campaign page
 * (plan 20261219_plan_ui_feedback_round.md, 8.1): title, round, whose turn it
 * is and the way to the fight; stressed when an own character acts now or
 * next. Loads only once the vault is unlocked in this tab (it never asks for
 * it) and reloads on the encounter signals. Hidden per page for this tab.
 * Paused fights have no pill; it comes back when the fight goes on.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import Icon from '../base/Icon';
import { getTranslations, type Locale } from '../../i18n';
import { ensureCampaignKeys, type CampaignKeys } from '../../lib/campaign/keys';
import { loadIdentityState, type Identity } from '../../lib/crypto/identity';
import { loadRunningEncounter, type LoadedEncounter } from '../../lib/encounters/client';
import { withTitle } from '../../lib/encounters/note';
import { fightPill } from '../../lib/encounters/pill';
import { deriveState } from '../../lib/encounters/state';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { formatMessage } from '../../lib/ui/format';
import { useEncounterNotes } from './useEncounterNotes';

const TABLES = ['campaign_encounters', 'campaign_encounter_events'] as const;
const IDENTITY_CHECK_MS = 30_000;
const hiddenKey = (path: string) => `realm:fight-pill-hidden:${path}`;

interface Props {
  lang: Locale;
  userId: string;
  campaignId: string;
  fightHref: string;
}

export default function FightPill({ lang, userId, campaignId, fightHref }: Props) {
  const dictionary = getTranslations(lang).encounters;
  const t = dictionary.pill;
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [shown, setShown] = useState<LoadedEncounter | null>(null);
  // Only while a fight runs: it may carry another name since a pause (FB-5)
  const [keys, setKeys] = useState<CampaignKeys | null>(null);
  const { notes } = useEncounterNotes(campaignId, keys, identity);
  const [run, setRun] = useState(0);
  const [hidden, setHidden] = useState(() => window.sessionStorage.getItem(hiddenKey(window.location.pathname)) === '1');

  useEffect(() => {
    if (identity) return;
    let active = true;
    const check = () =>
      loadIdentityState(userId)
        .then((state) => active && state.state === 'unlocked' && setIdentity(state.identity))
        .catch(() => undefined);
    void check();
    const timer = window.setInterval(check, IDENTITY_CHECK_MS);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [identity, userId]);

  useEffect(() => {
    if (!identity) return;
    let active = true;
    loadRunningEncounter(campaignId, identity)
      .then(async (result) => {
        const opened = result.encounter ? await ensureCampaignKeys(campaignId, identity) : null;
        if (!active) return;
        setKeys(opened);
        setShown(result.encounter ? result : null);
      })
      .catch((err: unknown) => console.error('[encounters] Loading the running fight for the pill failed:', err));
    return () => {
      active = false;
    };
  }, [campaignId, identity, run]);

  const reload = useCallback(() => setRun((count) => count + 1), []);
  useRealtime(campaignId, TABLES, reload, { enabled: identity !== null, throttleMs: 1000 });

  const pill = useMemo(() => (shown ? fightPill(withTitle(deriveState(shown.events, shown.authority), shown.encounter ? notes?.get(shown.encounter.id)?.note : undefined), shown.authority, userId, (type) => (type ? dictionary.run.unknownKinds[type] : dictionary.run.unknownCreature)) : null), [shown, notes, userId, dictionary]);

  if (!pill || hidden) return null;
  const hide = () => {
    window.sessionStorage.setItem(hiddenKey(window.location.pathname), '1');
    setHidden(true);
  };
  const status = pill.ownTurn ? t.ownTurn : pill.ownNext ? t.ownNext : pill.turnName ? formatMessage(t.turn, { name: pill.turnName }) : null;

  return (
    <aside className="realm-fight-pill" data-stress={pill.ownTurn || pill.ownNext || undefined} aria-label={t.label}>
      <Icon name="swords" className="shrink-0 text-accent" />
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-fg">{pill.title || dictionary.run.untitled}</p>
        <p className="truncate text-2xs text-fg-secondary" aria-live="polite">
          {[pill.round > 0 && formatMessage(t.round, { round: pill.round }), status].filter(Boolean).join(' · ')}
        </p>
      </div>
      <a className="realm-btn realm-btn--primary realm-btn--sm shrink-0" href={fightHref}>
        {dictionary.stage.join}
      </a>
      <button type="button" className="realm-btn realm-btn--ghost realm-btn--sm shrink-0" aria-label={t.hide} title={t.hide} onClick={hide}>
        <Icon name="close" />
      </button>
    </aside>
  );
}
