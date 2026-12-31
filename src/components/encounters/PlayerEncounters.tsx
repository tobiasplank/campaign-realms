/**
 * Encounters pages of players (phase P5d; split from EncountersApp.tsx, fix
 * plan documentation/20261223_audit_2a_fixplan.md, S9): the running fight with
 * their own characters, otherwise paused fights, the end screen and the last
 * reports.
 */
import { useEffect, useMemo } from 'react';
import Icon from '../base/Icon';
import { whenIdle } from '../../lib/ui/whenIdle';
import '../../i18n/parts/encounters';
import { useCampaignKeys } from '../campaign/workspace/useCampaignKeys';
import { useRunningFight } from '../../lib/encounters/useRunningFight';
import { fightHref, historyHref, type OpenEncountersProps } from './encounterPages';
import { EncounterRun, EndLoot, EncounterSummary, PausedFights, RecentFights } from './laterViews';
import LoadFailed from './LoadFailed';
import NoFight from './NoFight';
import OwnCharacterLinks, { useOwnPlay } from './OwnCharacterLinks';
import { useCharacterPortraits } from './useCharacterPortraits';
import { useCharacterSheets } from './useCharacterSheets';
import { useEncounterNotes } from './useEncounterNotes';
import { useEndedFight } from './useEndedFight';
import { useFightSettings } from './useFightSettings';
import { usePausedFights } from './usePausedFights';
import { useSheetCombat } from './useSheetCombat';

export default function PlayerEncounters(allProps: OpenEncountersProps) {
  const { identity, dictionary, ...props } = allProps;
  const t = dictionary.encounters;
  const running = useRunningFight(props.campaignId, identity);
  const { hiddenRolls, reactionSeconds, pursuitRules } = useFightSettings(props.campaignId, props, t.settings.failed);
  const { keys } = useCampaignKeys(props.campaignId, identity);
  const [ownPlay, reportPlay, blockedPlay] = useOwnPlay();
  const { sheets, watch } = useCharacterSheets({ ...props, ownPlay }, identity, keys, true);
  const initiativeMods = useMemo(() => new Map([...sheets].map(([id, derived]) => [id, derived.sheet.initiative])), [sheets]);
  const combat = useSheetCombat(sheets, dictionary, props.lang);
  const portraits = useCharacterPortraits(props.records, keys);
  const paused = usePausedFights(props.campaignId, identity, running.loaded);
  const { notes, reload: reloadNotes } = useEncounterNotes(props.campaignId, keys, identity);
  // The end screen of the encounter that ended last (G7)
  const { endMarks, past, shown } = useEndedFight(allProps, false, keys, running.loaded, notes);

  const fought = useMemo(() => {
    const own = new Set(props.ownRecords.map((record) => record.id));
    return (shown?.state.combatants ?? []).flatMap(({ characterId, name }) => (characterId && own.has(characterId) ? [{ id: characterId, name }] : []));
  }, [shown?.state, props.ownRecords]);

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
        <div className="space-y-8">
          {shown && (
            <EncounterSummary dictionary={dictionary} lang={props.lang} state={shown.state} endedAt={shown.endedAt} portraits={portraits} onClose={() => endMarks.add('closed')} note={shown.note} changed={shown.changed} you={shown.you} xpUsed={props.xpUsed} received={<EndLoot dictionary={dictionary} lang={props.lang} campaignId={props.campaignId} identity={identity} keys={props.xpUsed ? keys : null} title={shown.state.title} characters={fought} sheets={sheets} endedAt={shown.endedAt} />} />
          )}
          {!!paused?.length && (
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
              portraits={portraits}
              running={false}
              notice={props.view === 'fight'}
              onResumed={running.reload}
              onChanged={running.reload}
            />
          )}
          {running.loaded.paused.length > 0 ? null : props.view === 'fight' ? <NoFight dictionary={dictionary} isDm={false} campaignBase={props.campaignBase} below={!!shown} /> : <p className="text-sm text-fg-secondary">{t.playerWaiting}</p>}
          {props.view === 'list' && <RecentFights dictionary={dictionary} lang={props.lang} campaignId={props.campaignId} campaignBase={props.campaignBase} keys={keys} identity={identity} sources={props.sources} portraits={portraits} isDm={props.isDm} history={past.history} onChanged={past.reload} historyHref={historyHref(props.campaignBase)} />}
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
        reactionSeconds={reactionSeconds}
        hiddenRolls={hiddenRolls}
        pcSaves={combat.saves}
        pcFeatures={combat.features}
        pcChase={combat.chase}
          pursuitRules={pursuitRules}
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
      {watch}
      <OwnCharacterLinks props={allProps} sheets={sheets} loaded={running.loaded} paused={paused} onPlay={reportPlay} />
      {running.failed && running.loaded && <LoadFailed dictionary={dictionary} known locked={!!running.loaded.encounter} retry={running.reload} />}
      {renderView()}
    </>
  );
}
