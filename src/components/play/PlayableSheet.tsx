/**
 * The playable sheet shared by the character page and NPC pages: play state
 * (hit points, uses, rests, conditions), the roller and the sheet tabs.
 * Where the play state is stored is up to the page (`store`).
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ItemCareContext, useItemCare } from '../character/useItemCare';
import Alert from '../base/Alert';
import CharacterSheetTabs from '../character/sheet/CharacterSheetTabs';
import CoreStats from '../character/sheet/CoreStats';
import type { InventoryLedgerView } from '../character/useInventoryLedger';
import type { RulesLabels } from '../character/labels';
import type { CompanionEdit } from '../character/sheet/CompanionsTab';
import type { SpellbookEdit } from '../character/sheet/CopySpell';
import type { Locale } from '../../i18n';
import type { TranslationDictionary } from '../../i18n/en';
import type { SectionHandle, SectionValues } from '../../lib/characters/client';
import type { RulesContent } from '../../lib/rules/srd521/content';
import type { CharacterSheet } from '../../lib/rules/srd521/types';
import { deriveCharacterSheet } from '../../lib/rules/srd521/derive';
import { sheetContextOf } from '../../lib/items/carried';
import { resolveBuild } from '../../lib/rules/srd521/choices';
import { restSwapSlots, withRestChoices } from '../../lib/rules/srd521/restChoices';
import type { RestKind } from '../../lib/srd/schema';
import { emptyPlayState, isDead, isDying, keepCompanions, normalizePlayState, playLimits, setCondition, setExhaustion, withoutOwnXp, type CharacterPlayState, type PlayLimits } from '../../lib/play/state';
import { activeConditions, speedWithConditions } from '../../lib/play/conditions';
import PlayPanel, { RollModeSwitch } from './PlayPanel';
import RestChoicesPanel from './RestChoicesPanel';
import ConditionsBar from './ConditionsBar';
import { usePlayState, type PlayStateStore, type PlayStateWriter } from './usePlayState';
import { useEncounterLink, type EncounterLinkTarget } from '../encounters/useEncounterLink';
import { useRoller, type Roller, type RollConditions } from './useRoller';

/** The opened sections the playable sheet needs */
export interface PlayOpened {
  sheet: SectionValues['sheet'] | null;
  story: SectionValues['story'] | null;
  state: { value: CharacterPlayState; handle: SectionHandle } | null;
  /** The stored play state exists but can't be read */
  stateDamaged: boolean;
}

/** Play state, limits, active conditions and roller of a complete character */
export interface PlaySessionValue {
  play: PlayStateStore;
  /** The sheet at the table: the approved build with the choices changed after Long Rests */
  sheet: CharacterSheet;
  /** The build has choices the rules let change after a short or long rest */
  restSwaps: Record<RestKind, boolean>;
  limits: PlayLimits;
  roller: Roller;
  conditions: RollConditions;
}

/**
 * Holds the play state once the sections are open, for the header (Heroic
 * Inspiration on the portrait) and the play panel below it.
 */
export function PlaySession({
  keyVersion,
  writable,
  store,
  userId,
  opened,
  sheet,
  content,
  dictionary,
  name,
  dropOwnXp,
  encounterLink = null,
  children,
}: {
  /** In a campaign: books changes from the running encounter and reports hit points (phase P6b) */
  encounterLink?: EncounterLinkTarget | null;
  /** The character plays in a campaign: its own XP lapse (plan section 12.2) */
  dropOwnXp: boolean;
  /** Key version for a new play state section */
  keyVersion: number;
  /** False while the sections can't be written (rekey pending) */
  writable: boolean;
  store: PlayStateWriter;
  /** Who rolls (roll log) */
  userId: string;
  opened: PlayOpened;
  sheet: CharacterSheet;
  content: RulesContent;
  dictionary: TranslationDictionary;
  name: string;
  children: (session: PlaySessionValue) => ReactNode;
}) {
  const limits = useMemo(() => playLimits(sheet, content), [sheet, content]);
  const play = usePlayState({
    keyVersion,
    // Play state of companions no longer on the sheet is dropped with the next save
    initial: keepCompanions(normalizePlayState(opened.state?.value ?? emptyPlayState(), limits), (opened.sheet?.companions ?? []).map((companion) => companion.id)),
    handle: opened.state?.handle ?? null,
    limits,
    // A damaged section can't be replaced (its key grant stays); a pending rekey changes the key version
    enabled: !opened.stateDamaged && writable,
    store,
  });
  const { state, update } = play;
  useEncounterLink({ link: encounterLink, state, update, limits, enabled: !opened.stateDamaged && writable, bookedText: dictionary.encounters.run.booked });
  const zeroHp = isDying(state, limits);
  const conditions = useMemo(
    () => ({ active: activeConditions(state.conditions ?? [], state.exhaustion ?? 0, zeroHp), exhaustion: state.exhaustion ?? 0 }),
    [state.conditions, state.exhaustion, zeroHp],
  );
  const roller = useRoller(userId, name, dictionary, conditions);
  useEffect(() => {
    if (dropOwnXp && state.xp !== undefined && !opened.stateDamaged && writable) update(withoutOwnXp(state));
  }, [dropOwnXp, state, update, opened.stateDamaged, writable]);
  const build = opened.sheet?.build ?? null;
  // Limits stay on the approved sheet; only the picks (spells, masteries) follow the rest choices
  const playSheet = useMemo(() => {
    if (!build || !state.restChoices) return sheet;
    const effective = withRestChoices(build, state.restChoices, content);
    return effective === build || !sheet ? sheet : deriveCharacterSheet(effective, content, sheetContextOf(sheet));
  }, [build, state.restChoices, content, sheet]);
  const restSwaps = useMemo(() => {
    const resolved = build ? resolveBuild(build, content) : null;
    return { short: resolved ? restSwapSlots(resolved, content, 'short').length > 0 : false, long: resolved ? restSwapSlots(resolved, content, 'long').length > 0 : false };
  }, [build, content]);
  return <>{children({ play, sheet: playSheet, restSwaps, limits, roller, conditions })}</>;
}

/** Hit points with the core values above the clickable sheet tabs */
export function PlayableSheet({
  session,
  opened,
  content,
  labels,
  dictionary,
  lang,
  userId,
  companionEdit,
  spellbookEdit,
  inventory,
}: {
  companionEdit?: CompanionEdit;
  spellbookEdit?: SpellbookEdit;
  inventory: InventoryLedgerView | null;
  session: PlaySessionValue;
  opened: PlayOpened;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  lang: Locale;
  userId: string;
}) {
  const t = dictionary.characters.play;
  const { play, limits, roller, conditions, restSwaps } = session;
  const sheet = session.sheet;
  const [restOpen, setRestOpen] = useState<RestKind | null>(null);
  const [restCount, setRestCount] = useState(0);
  const openRest = (rest: RestKind) => {
    setRestOpen(rest);
    setRestCount((count) => count + 1);
  };
  const build = opened.sheet?.build ?? null;
  const playProps = { state: play.state, limits, onChange: play.update };
  const speed = speedWithConditions(sheet.speed, conditions.active, conditions.exhaustion);
  const itemName = useCallback((ref: string) => labels.entry('item', ref), [labels]);
  const care = useItemCare({ sheet, content, ledger: inventory, state: play.state, update: play.update, roller, dictionary, itemName });
  return (
    <ItemCareContext.Provider value={care}>
      {opened.stateDamaged && <Alert tone="warning">{t.stateDamaged}</Alert>}
      {play.failed && <Alert tone="danger">{t.saveFailed}</Alert>}
      <PlayPanel
        state={play.state}
        limits={limits}
        onChange={play.update}
        roller={roller}
        dictionary={dictionary}
        className="realm-sheet-header"
        onLongRest={restSwaps.long ? () => openRest('long') : undefined}
        onShortRest={restSwaps.short ? () => openRest('short') : undefined}
        stats={<CoreStats sheet={sheet} labels={labels} dictionary={dictionary} roller={roller} speed={speed} />}
        conditions={
          <ConditionsBar
            set={play.state.conditions ?? []}
            onSet={(condition, on) => play.update(setCondition(play.state, condition, on))}
            exhaustion={{ level: play.state.exhaustion ?? 0, onChange: (level) => play.update(setExhaustion(play.state, level)) }}
            active={conditions.active}
            dictionary={dictionary}
            disabled={isDead(play.state)}
          />
        }
      />
      {restOpen && build && (
        // A new rest starts a new panel: its limits count from the picks at that rest
        <RestChoicesPanel key={`${restOpen}-${restCount}`} rest={restOpen} build={build} state={play.state} onChange={play.update} onClose={() => setRestOpen(null)} content={content} labels={labels} dictionary={dictionary} />
      )}
      <CharacterSheetTabs
        sheet={sheet}
        build={build}
        story={opened.story}
        notes={opened.sheet?.notes ?? ''}
        references={opened.sheet?.references}
        content={content}
        labels={labels}
        dictionary={dictionary}
        lang={lang}
        userId={userId}
        roller={roller}
        play={playProps}
        toolbar={<RollModeSwitch roller={roller} dictionary={dictionary} />}
        companions={opened.sheet?.companions ?? []}
        companionEdit={companionEdit}
        spellbookEdit={spellbookEdit}
        inventory={inventory}
      />
    </ItemCareContext.Provider>
  );
}

