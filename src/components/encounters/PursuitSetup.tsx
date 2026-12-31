/**
 * Setting up a pursuit on the distance track (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 3, house rule): DM roles choose who flees, who pursues and from how far,
 * in the lobby or in the middle of a fight. A line says how such a pursuit
 * usually ends. What the event holds stands in pursuitSetup.ts.
 */
import { useEffect, useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import NumberStepper from '../base/NumberStepper';
import SegmentedControl from '../base/SegmentedControl';
import SelectField from '../base/SelectField';
import type { Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/encounters';
import '../../i18n/parts/fightStart';
import type { TranslationDictionary } from '../../i18n/en';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { newPid, SURROUNDINGS, type PlannedPursuit, type PursuitEvent, type Surroundings } from '../../lib/encounters/events';
import type { ChaseValues } from '../../lib/encounters/pursuit';
import { pursuitOdds, steadyDice } from '../../lib/encounters/pursuitOdds';
import { RULE_RANGES, type PursuitRules } from '../../lib/encounters/pursuitRules';
import { defaultRoles, pursuitEvent, PURSUIT_ROLES, runnerBody, speedGap, type PursuitPlan, type PursuitRole } from '../../lib/encounters/pursuitSetup';
import { loadSheetExhaustion } from '../../lib/encounters/sheetExhaustion';
import type { Combatant, EncounterState } from '../../lib/encounters/state';
import { formatMessage } from '../../lib/ui/format';
import { formatMeasure } from '../../lib/ui/units';
import CombatantAvatar from './CombatantAvatar';
import type { CharacterPicture } from './useCharacterPortraits';
import '../../styles/fight.css';

const PRESETS = ['near', 'medium', 'far'] as const;
/** Players' side first, opponents last */
const CAMPS: readonly Combatant['camp'][] = ['friend', 'neutral', 'foe'];

interface PursuitSetupProps {
  dictionary: TranslationDictionary;
  lang: Locale;
  campaignId: string;
  keys: CampaignKeys;
  state: EncounterState;
  rules: PursuitRules;
  /** What the prepared encounter says, for the first pursuit */
  planned: PlannedPursuit | null;
  /** Pursuit values of player characters from their sheets, by character id */
  pcChase: ReadonlyMap<string, ChaseValues>;
  portraits: ReadonlyMap<string, CharacterPicture>;
  /** Sends right now */
  busy: boolean;
  /** Nothing can be sent */
  locked: boolean;
  onStart: (event: PursuitEvent) => void;
  onClose: () => void;
}

export default function PursuitSetup({ dictionary, lang, campaignId, keys, state, rules, planned, pcChase, portraits, busy, locked, onStart, onClose }: PursuitSetupProps) {
  const t = dictionary.fightStart.setup;
  const [id] = useState(newPid);
  const [roles, setRoles] = useState<ReadonlyMap<string, PursuitRole>>(() => defaultRoles(state, planned?.quarry));
  const [distances, setDistances] = useState<ReadonlyMap<string, number>>(() => new Map(planned?.distance === undefined ? [] : state.combatants.map((item) => [item.pid, planned.distance ?? rules.medium])));
  const [surroundings, setSurroundings] = useState<Surroundings | null>(planned ? (planned.surroundings ?? null) : (state.ground ?? 'town'));
  /** Exhaustion on the sheets, null until read */
  const [levels, setLevels] = useState<ReadonlyMap<string, number> | null>(null);
  const characterIds = state.combatants.flatMap((item) => item.characterId ?? []).join(' ');
  useEffect(() => {
    let active = true;
    loadSheetExhaustion(campaignId, keys, characterIds ? characterIds.split(' ') : [])
      .catch((err: unknown) => {
        console.error('[encounters] Reading the Exhaustion failed:', err instanceof Error ? err.name : 'unknown');
        return new Map<string, number>();
      })
      .then((loaded) => active && setLevels(loaded));
    return () => {
      active = false;
    };
  }, [campaignId, keys, characterIds]);
  const unread = levels !== null && characterIds !== '' && characterIds.split(' ').some((characterId) => !levels.has(characterId));

  const roleOf = (item: Combatant): PursuitRole => roles.get(item.pid) ?? 'out';
  const distanceOf = (pid: string) => distances.get(pid) ?? rules.medium;
  const bodies = useMemo(
    () => new Map(state.combatants.map((item) => [item.pid, item.characterId ? runnerBody(item, pcChase.get(item.characterId), rules, levels?.get(item.characterId) ?? 0) : runnerBody(item, item.chase, rules)])),
    [state.combatants, pcChase, rules, levels],
  );
  const plan: PursuitPlan = { id, roles, distances, bodies, rules, surroundings };
  const event = pursuitEvent(plan);
  const gap = speedGap(plan);
  const nameOf = (pid: string) => state.combatants.find((item) => item.pid === pid)?.name ?? '';
  const feet = (value: number) => formatMeasure(value, 'foot', lang);

  const pursuers = state.combatants.filter((item) => roleOf(item) === 'pursuer');
  const quarry = state.combatants.filter((item) => roleOf(item) === 'quarry');
  const turnOf = (item: Combatant) => bodies.get(item.pid)?.feet ?? 0;
  const slowest = quarry.reduce<Combatant | null>((least, item) => (!least || turnOf(item) < turnOf(least) ? item : least), null);
  const nearest = pursuers.length > 0 ? Math.min(...pursuers.map((item) => distanceOf(item.pid))) : rules.medium;
  const quarrySpeed = slowest ? turnOf(slowest) : 0;
  const pursuerSpeed = Math.max(0, ...pursuers.map(turnOf));
  const count = pursuers.length;
  const odds = useMemo(
    () => (quarrySpeed > 0 && count > 0 ? pursuitOdds({ rules, distance: nearest, pursuers: count, quarrySpeed, pursuerSpeed, random: steadyDice() }) : null),
    [rules, nearest, count, quarrySpeed, pursuerSpeed],
  );
  const values = { distance: feet(nearest), quarry: slowest?.name ?? '', count, caught: Math.round((odds?.caught ?? 0) * 10), rounds: Math.max(2, Math.round(odds?.rounds ?? 0)) };
  const sameSpeed = new Set([...quarry, ...pursuers].map(turnOf)).size === 1;

  const preset = PRESETS.find((name) => pursuers.length > 0 && pursuers.every((item) => distanceOf(item.pid) === rules[name])) ?? null;
  const current = state.turn ? nameOf(state.turn) : '';
  const rows = [...state.combatants].sort((a, b) => CAMPS.indexOf(a.camp) - CAMPS.indexOf(b.camp));

  return (
    <Dialog
      open
      size="lg"
      title={t.title}
      closeLabel={dictionary.ui.close}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>
            {dictionary.ui.cancel}
          </Button>
          <Button variant="primary" busy={busy} disabled={locked || event === null || levels === null} onClick={() => event && onStart(event)}>
            {t.start}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {current && <Alert>{formatMessage(t.fromFight, { name: current })}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label={t.surroundings}
            value={surroundings ?? 'none'}
            options={[...SURROUNDINGS.map((value) => ({ value, label: t.places[value] })), { value: 'none' as const, label: t.noTable }]}
            onChange={(value) => setSurroundings(value === 'none' ? null : value)}
          />
          <div className="space-y-1.5">
            <span className="realm-field-label">{t.distanceForAll}</span>
            <SegmentedControl
              label={t.distanceForAll}
              value={preset}
              options={PRESETS.map((value) => ({ value, label: formatMessage(t.distances[value], { distance: feet(rules[value]) }) }))}
              onChange={(value) => value && setDistances(new Map(state.combatants.map((item) => [item.pid, rules[value]])))}
            />
          </div>
        </div>
        <section aria-labelledby="pursuit-sides">
          <h3 id="pursuit-sides" className="realm-fight-heading mb-2">
            {t.who}
          </h3>
          <ul className="realm-surface realm-list-rule realm-picture-rows realm-count-rows">
            {rows.map((item) => (
              <li key={item.pid}>
                <span className="realm-picture-rows__link">
                  <CombatantAvatar combatant={item} portraits={portraits} size="sm" plain className="realm-fight-portrait" />
                  <span className="min-w-0 flex-1">
                    <span className="realm-picture-rows__name">{item.name}</span>
                    <span className="realm-picture-rows__detail">{item.health === 'defeated' ? dictionary.encounters.run.health.defeated : formatMessage(t.perTurn, { distance: feet(turnOf(item)) })}</span>
                  </span>
                </span>
                <span className="ms-auto flex flex-wrap items-center justify-end gap-2">
                  {roleOf(item) === 'pursuer' && (
                    <NumberStepper
                      {...RULE_RANGES.near}
                      value={distanceOf(item.pid)}
                      onChange={(value) => setDistances((all) => new Map(all).set(item.pid, value))}
                      label={formatMessage(t.distanceOf, { name: item.name })}
                      decreaseLabel={formatMessage(t.closer, { name: item.name })}
                      increaseLabel={formatMessage(t.further, { name: item.name })}
                      format={feet}
                    />
                  )}
                  <SelectField
                    hideLabel
                    className="w-40"
                    label={formatMessage(t.roleOf, { name: item.name })}
                    value={roleOf(item)}
                    options={PURSUIT_ROLES.map((value) => ({ value, label: t.roles[value] }))}
                    onChange={(role) => setRoles((all) => new Map(all).set(item.pid, role))}
                  />
                </span>
              </li>
            ))}
          </ul>
        </section>
        {unread && <Alert tone="warning">{t.exhaustionFailed}</Alert>}
        {event === null ? (
          <Alert>{t.sidesMissing}</Alert>
        ) : gap ? (
          <Alert tone="warning">
            <strong>{formatMessage(t.faster, gap.faster === 'pursuer' ? { faster: nameOf(gap.pursuer), slower: nameOf(gap.quarry) } : { faster: nameOf(gap.quarry), slower: nameOf(gap.pursuer) })}</strong>{' '}
            {formatMessage(gap.faster === 'pursuer' ? t.soonOver : t.hardToCatch, values)}
            {gap.faster === 'pursuer' && nearest < rules.far && ` ${formatMessage(t.moreTime, { distance: feet(rules.far), quarry: values.quarry })}`}
          </Alert>
        ) : (
          <Alert>
            {sameSpeed && `${t.sameSpeed} `}
            {formatMessage(count === 1 ? t.odds.one : t.odds.other, values)}
          </Alert>
        )}
        <p className="text-2xs text-fg-secondary">{t.houseRule}</p>
      </div>
    </Dialog>
  );
}
