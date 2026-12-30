/**
 * Paused fights on the encounters and the fight page (plan
 * 20261221_plan_next_stage/02_interface_polish.md, 4.1 and 4.5) as rows:
 * title, round and characters; players see nothing new about opponents (D12).
 * DM roles resume a fight, end it for good or give it another title and a
 * note everyone reads (FB-5).
 */
import { useState } from 'react';
import type { OpenPausedFight } from './usePausedFights';
import ActionMenu from '../base/ActionMenu';
import Button from '../base/Button';
import { useConfirmation } from '../base/ConfirmBar';
import { later } from '../base/Later';
import FightRow, { againstText, FIGHT_LIST } from './FightRow';
import type { CharacterPicture } from './useCharacterPortraits';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/encounters';
import type { Locale } from '../../i18n';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import { encounterErrorText, encounterErrorTone } from '../../lib/encounters/client';
import { endEncounter, resumeEncounter } from '../../lib/encounters/sending';
import { cardSides } from '../../lib/encounters/card';
import { playerView } from '../../lib/encounters/conceal';
import { saveEncounterNote, type OpenNote } from '../../lib/encounters/notes';
import { isOldPause } from '../../lib/encounters/pause';
import { stateOf } from '../../lib/encounters/openedFights';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import '../../styles/fight.css';

// Loaded when it is shown (fix plan S8)
const EditFightDialog = later(() => import('./EditFightDialog'));

interface PausedFightsProps {
  dictionary: TranslationDictionary;
  lang: Locale;
  campaignId: string;
  keys: CampaignKeys;
  identity: Identity;
  /** Titles and notes DM roles gave them; null while loading */
  notes: ReadonlyMap<string, OpenNote> | null;
  onNoted: () => void;
  isDm: boolean;
  fights: readonly OpenPausedFight[] | null;
  /** A fight runs: no other can go on */
  running: boolean;
  /** Fight page: says first that the DM paused the fight */
  notice?: boolean;
  portraits: ReadonlyMap<string, CharacterPicture>;
  onResumed: () => void;
  onChanged: () => void;
}

export default function PausedFights({ dictionary, lang, campaignId, keys, identity, notes, onNoted, isDm, fights, running, notice = false, portraits, onResumed, onChanged }: PausedFightsProps) {
  const t = dictionary.encounters.pause;
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; original: string } | null>(null);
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
      showToast(encounterErrorText(err, t.resumeFailed), encounterErrorTone(err));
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
      showToast(encounterErrorText(err, t.endFailed), encounterErrorTone(err));
    } finally {
      setBusy(null);
      onChanged();
    }
  };

  return (
    <section className="space-y-3" aria-labelledby="paused-fights">
      <h2 id="paused-fights" className="realm-fight-heading realm-fight-heading--action">
        {notice ? t.notice : t.heading}
      </h2>
      {notice && !isDm && <p className="text-sm text-fg-secondary">{t.noticeHint}</p>}
      {isDm && running && <p className="text-xs text-fg-secondary">{t.blocked}</p>}
      <ul className={FIGHT_LIST}>
        {fights.map((fight) => {
          const full = fight.loaded ? stateOf(fight.loaded) : null;
          const state = full && (isDm ? full : playerView(full, (type) => (type ? dictionary.encounters.run.unknownKinds[type] : dictionary.encounters.run.unknownCreature)));
          const note = notes?.get(fight.id)?.note;
          const title = note?.title || state?.title || dictionary.encounters.run.untitled;
          const sides = state && cardSides(state.combatants);
          const old = isDm && isOldPause(fight.pausedAt, now);
          return (
            <FightRow
              key={fight.id}
              dictionary={dictionary}
              title={title}
              facts={[
                ...(state && state.round > 0 ? [formatMessage(dictionary.encounters.run.round, { round: state.round })] : []),
                <span key="since" className={old ? 'text-warning' : undefined}>
                  {sinceText(fight.pausedAt)}
                </span>,
              ]}
              meta={[
                ...(sides ? [againstText(sides.opponents, sides.unknown, dictionary)] : []),
                ...(state?.brief?.place ? [state.brief.place] : []),
                ...(fight.loaded
                  ? []
                  : [
                      <span key="unreadable" className="text-warning">
                        {t.unreadable}
                      </span>,
                    ]),
              ]}
              image={sides?.lead?.image ?? null}
              party={sides?.party}
              portraits={portraits}
                actions={
                  isDm ? (
                    <>
                      <Button size="sm" busy={busy === fight.id} disabled={running || busy !== null} aria-label={formatMessage(t.resumeNamed, { title })} onClick={() => void resume(fight.id)}>
                        {t.resume}
                      </Button>
                      <ActionMenu
                        label={formatMessage(t.menu, { title })}
                        busy={busy === fight.id}
                        items={[
                          ...(state && notes ? [{ id: 'edit', label: dictionary.encounters.manage.edit, icon: 'pencil' as const, onSelect: () => setEditing({ id: fight.id, original: state.title }) }] : []),
                          { id: 'end', label: t.end, icon: 'flag', tone: 'danger', onSelect: () => ask({ key: fight.id, text: t.endText, label: t.end, run: () => end(fight.id) }) },
                        ]}
                      />
                    </>
                  ) : undefined
                }
              >
                {note?.note && <p className="whitespace-pre-line break-words text-sm">{note.note}</p>}
                {bar(fight.id)}
              </FightRow>
          );
        })}
      </ul>
      {editing && (
        <EditFightDialog
          dictionary={dictionary}
          fight={{ title: notes?.get(editing.id)?.note.title ?? editing.original, note: notes?.get(editing.id)?.note.note ?? '' }}
          first={{ title: editing.original }}
          save={(edit) => saveEncounterNote({ campaignId, encounterId: editing.id, original: editing.original, edit, stored: notes?.get(editing.id), keys, identity })}
          onClose={() => setEditing(null)}
          onSaved={onNoted}
        />
      )}
    </section>
  );
}
