/**
 * Paused fights on the encounters and the fight page (plan
 * 20261221_plan_next_stage/02_interface_polish.md, 4.1 and 4.5): title,
 * round and characters; players see their own characters only and nothing
 * new about opponents (D12). DM roles resume a fight or end it for good.
 */
import { useState } from 'react';
import type { CharacterPicture } from './useCharacterPortraits';
import type { OpenPausedFight } from './usePausedFights';
import ActionMenu from '../base/ActionMenu';
import Button from '../base/Button';
import { useConfirmation } from '../base/ConfirmBar';
import Icon from '../base/Icon';
import CombatantAvatar from './CombatantAvatar';
import type { TranslationDictionary } from '../../i18n/en';
import type { Locale } from '../../i18n';
import { encounterErrorText, endEncounter, resumeEncounter } from '../../lib/encounters/client';
import { isOldPause } from '../../lib/encounters/pause';
import { deriveState } from '../../lib/encounters/state';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';

interface PausedFightsProps {
  dictionary: TranslationDictionary;
  lang: Locale;
  campaignId: string;
  userId: string;
  isDm: boolean;
  fights: readonly OpenPausedFight[] | null;
  /** A fight runs: no other can go on */
  running: boolean;
  portraits: ReadonlyMap<string, CharacterPicture>;
  /** Fight page: says first that the DM paused the fight */
  notice?: boolean;
  onResumed: () => void;
  onChanged: () => void;
}

export default function PausedFights({ dictionary, lang, campaignId, userId, isDm, fights, running, portraits, notice = false, onResumed, onChanged }: PausedFightsProps) {
  const t = dictionary.encounters.pause;
  const [busy, setBusy] = useState<string | null>(null);
  const { ask, bar } = useConfirmation(dictionary.ui.cancel);
  if (!fights || fights.length === 0) return null;
  const day = new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' });
  const now = Date.now();
  const sinceText = (pausedAt: string) => {
    const date = new Date(pausedAt);
    if (!isDm || !isOldPause(pausedAt, now)) return formatMessage(t.since, { date: day.format(date) });
    const sameYear = date.getFullYear() === new Date(now).getFullYear();
    return formatMessage(t.sinceLong, { month: new Intl.DateTimeFormat(lang, { month: 'long', ...(sameYear ? {} : { year: 'numeric' }) }).format(date) });
  };

  const resume = async (id: string) => {
    setBusy(id);
    try {
      await resumeEncounter(campaignId, id);
      showToast(t.resumed);
      onResumed();
    } catch (err) {
      console.error('[encounters] Resuming the fight failed:', err);
      showToast(encounterErrorText(err, t.resumeFailed), 'danger');
      onChanged();
    } finally {
      setBusy(null);
    }
  };
  const end = async (id: string) => {
    setBusy(id);
    try {
      await endEncounter(campaignId, id);
      showToast(dictionary.encounters.run.ended);
    } catch (err) {
      console.error('[encounters] Ending the paused fight failed:', err);
      showToast(encounterErrorText(err, t.endFailed), 'danger');
    } finally {
      setBusy(null);
      onChanged();
    }
  };

  return (
    <section className="space-y-3" aria-labelledby="paused-fights">
      <h2 id="paused-fights" className="font-serif text-lg font-bold text-heading">
        {notice ? t.notice : t.heading}
      </h2>
      {notice && !isDm && <p className="text-sm text-fg-secondary">{t.noticeHint}</p>}
      {isDm && running && <p className="text-xs text-fg-muted">{t.blocked}</p>}
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] gap-3">
        {fights.map((fight) => {
          const state = fight.loaded ? deriveState(fight.loaded.events, fight.loaded.authority) : null;
          const owners = fight.loaded?.authority.owners;
          const title = state?.title || dictionary.encounters.run.untitled;
          const heroes = state?.combatants.filter((item) => item.kind === 'pc' && (isDm || (!!item.characterId && owners?.get(item.characterId) === userId))) ?? [];
          const old = isDm && isOldPause(fight.pausedAt, now);
          return (
            <li key={fight.id} className="flex flex-col gap-3 rounded-xl border border-line-accent realm-surface p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="flex items-center gap-2 font-serif text-base font-semibold text-heading">
                    <Icon name="circle-pause" className="shrink-0 text-accent" />
                    <span className="min-w-0 break-words">{title}</span>
                  </h3>
                  <p className={`text-xs ${old ? 'text-warning' : 'text-fg-muted'}`}>
                    {state && state.round > 0 && `${formatMessage(dictionary.encounters.run.round, { round: state.round })} · `}
                    {sinceText(fight.pausedAt)}
                  </p>
                  {!fight.loaded && <p className="text-xs text-warning">{t.unreadable}</p>}
                </div>
                {isDm && (
                  <ActionMenu
                    label={formatMessage(t.menu, { title })}
                    busy={busy === fight.id}
                    items={[{ id: 'end', label: t.end, icon: 'flag', tone: 'danger', onSelect: () => ask({ key: fight.id, text: t.endText, label: t.end, run: () => end(fight.id) }) }]}
                  />
                )}
              </div>
              {heroes.length > 0 && (
                <ul className="flex flex-wrap gap-x-3 gap-y-1" aria-label={t.characters}>
                  {heroes.map((item) => (
                    <li key={item.pid} className="inline-flex items-center gap-1.5 text-xs text-fg-secondary">
                      <CombatantAvatar combatant={item} portraits={portraits} size="xs" />
                      {item.name}
                    </li>
                  ))}
                </ul>
              )}
              {isDm && (
                <div className="mt-auto">
                  <Button size="sm" variant="primary" icon="circle-play" busy={busy === fight.id} disabled={running || busy !== null} aria-label={formatMessage(t.resumeNamed, { title })} onClick={() => void resume(fight.id)}>
                    {t.resume}
                  </Button>
                </div>
              )}
              {bar(fight.id)}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
