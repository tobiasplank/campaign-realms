/**
 * Encounters pages of players (phase P5d; split from EncountersApp.tsx, fix
 * plan documentation/20261223_audit_2a_fixplan.md, S9): the running fight with
 * their own characters, otherwise paused fights, the end screen and the last
 * reports.
 */
import { useEffect, useMemo, useState } from 'react';
import Icon from '../base/Icon';
import { whenIdle } from '../../lib/ui/whenIdle';
import '../../i18n/parts/encounters';
import { ensureCampaignKeys, type CampaignKeys } from '../../lib/campaign/keys';
import { useRunningFight } from '../../lib/encounters/useRunningFight';
import { fightHref, historyHref, type OpenEncountersProps } from './encounterPages';
import { EncounterRun, EncounterSummary } from './laterViews';
import LoadFailed from './LoadFailed';
import NoFight from './NoFight';
import OwnCharacterLinks, { useOwnPlay } from './OwnCharacterLinks';
import PausedFights from './PausedFights';
import RecentFights from './RecentFights';
import { useCharacterPortraits } from './useCharacterPortraits';
import { useCharacterSheets } from './useCharacterSheets';
import { useEncounterNotes } from './useEncounterNotes';
import { useEndedFight } from './useEndedFight';
import { useHiddenRolls } from './useHiddenRolls';
import { usePausedFights } from './usePausedFights';
import { useSheetCombat } from './useSheetCombat';

export default function PlayerEncounters(allProps: OpenEncountersProps) {
  const { identity, dictionary, ...props } = allProps;
  const t = dictionary.encounters;
  const running = useRunningFight(props.campaignId, identity);
  const [hiddenRolls] = useHiddenRolls(props.campaignId, props.hiddenRolls, t.settings.failed);
  const [keys, setKeys] = useState<CampaignKeys | null>(null);
  useEffect(() => {
    void ensureCampaignKeys(props.campaignId, identity)
      .then(setKeys)
      .catch((err) => console.error('[encounters] Opening the keys failed:', err));
  }, [props.campaignId, identity]);
  const { sheets } = useCharacterSheets(props, identity, keys, true);
  const initiativeMods = useMemo(() => new Map([...sheets].map(([id, derived]) => [id, derived.sheet.initiative])), [sheets]);
  const [ownPlay, reportPlay, blockedPlay] = useOwnPlay();
  const combat = useSheetCombat(sheets, dictionary, props.lang);
  const portraits = useCharacterPortraits(props.records, keys);
  const paused = usePausedFights(props.campaignId, identity, running.loaded);
  const { notes, reload: reloadNotes } = useEncounterNotes(props.campaignId, keys, identity);
  // The end screen of the encounter that ended last (G7)
  const { endMarks, past, shown } = useEndedFight(allProps, false, keys, running.loaded, notes);

  // The end screen comes the moment a fight ends
  useEffect(() => whenIdle(EncounterSummary.preload), []);

  // Players have nothing else on the list page: a running fight takes them to its page (S1)
  const toFight = props.view === 'list' && !!running.loaded?.encounter;
  useEffect(() => {
    if (toFight) window.location.replace(fightHref(props.campaignBase));
  }, [toFight, props.campaignBase]);

  // The links stay mounted while a fight is paused, resumed or ends
  const renderView = () => {
    if (running.failed && !running.loaded) return <LoadFailed dictionary={dictionary} known={false} denied={running.denied} retry={running.reload} />;
    if (!running.loaded || !keys || toFight) return <Icon name="loader" className="animate-spin text-accent" />;
    if (!running.loaded.encounter)
      return (
        <div className="space-y-4">
          {shown && (
            <EncounterSummary dictionary={dictionary} lang={props.lang} state={shown.state} endedAt={shown.endedAt} portraits={portraits} onClose={() => endMarks.add('closed')} note={shown.note} changed={shown.changed} you={shown.you} />
          )}
          <PausedFights
            dictionary={dictionary}
            lang={props.lang}
            campaignId={props.campaignId}
            keys={keys}
            identity={identity}
            notes={notes}
            onNoted={reloadNotes}
            isDm={false}
            fights={paused}
            running={false}
            portraits={portraits}
            notice={props.view === 'fight'}
            onResumed={running.reload}
            onChanged={running.reload}
          />
          {running.loaded.paused.length > 0 ? null : props.view === 'fight' ? <NoFight t={t} href={null} /> : <p className="text-sm text-fg-muted">{t.playerWaiting}</p>}
          {props.view === 'list' && <RecentFights dictionary={dictionary} lang={props.lang} campaignId={props.campaignId} keys={keys} identity={identity} sources={props.sources} portraits={portraits} isDm={props.isDm} history={past.history} onChanged={past.reload} historyHref={historyHref(props.campaignBase)} />}
        </div>
      );
    return (
      <>
      <EncounterRun
        lang={props.lang}
        dictionary={dictionary}
        campaignId={props.campaignId}
        userId={props.userId}
        isDm={false}
        keys={keys}
        initiativeMods={initiativeMods}
        pcAttacks={combat.attacks}
        pcArmor={combat.armor}
        pcSpeed={combat.speed}
        pcSheets={sheets}
        reactionSeconds={props.reactionSeconds}
        hiddenRolls={hiddenRolls}
        pcSaves={combat.saves}
        pcFeatures={combat.features}
        pcChase={combat.chase}
          pursuitRules={props.pursuitRules}
        ownPlay={ownPlay}
        blockedPlay={blockedPlay}
        portraits={portraits}
        loaded={{ ...running.loaded, encounter: running.loaded.encounter }}
        title={notes?.get(running.loaded.encounter.id)?.note.title}
        stale={running.failed}
        onChanged={running.reload}
      />
      </>
    );
  };
  return (
    <>
      <OwnCharacterLinks props={allProps} sheets={sheets} loaded={running.loaded} paused={paused} onPlay={reportPlay} />
      {running.failed && running.loaded && <LoadFailed dictionary={dictionary} known locked={!!running.loaded.encounter} retry={running.reload} />}
      {renderView()}
    </>
  );
}
