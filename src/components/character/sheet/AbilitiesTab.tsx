/**
 * "Rolls" tab: ability checks, saving throws as wide pills (three per row),
 * skills in alphabetical order or grouped by ability (a device setting),
 * senses with passive values, defenses and weaknesses. Each value has its
 * rules explanation in the detail drawer: a small "i" on rolling values,
 * the whole surface on senses, defenses and weaknesses.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import DetailDrawer from '../../base/DetailDrawer';
import InfoDot, { InfoMarker } from './InfoDot';
import Icon from '../../base/Icon';
import SegmentedControl from '../../base/SegmentedControl';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/vocabulary';
import { ABILITIES, SKILLS, type Ability, type MonsterDetail, type Skill } from '../../../lib/srd/schema';
import type { CharacterSheet } from '../../../lib/rules/srd521/types';
import { formatMessage } from '../../../lib/ui/format';
import type { Roller } from '../../play/useRoller';
import { AbilityGrid, Rollable } from '../CharacterSheetView';
import type { RulesLabels } from '../labels';
import SearchAlias from './SearchAlias';
import { searchId, useSearchFilter, useSearchModule } from './searchContext';
import { formatMeasure } from '../../../lib/ui/units';
import { OTHER_SENSES, type TraitRollMode } from '../../../lib/rules/srd521/grantEffects';
import '../../../styles/play.css';
import '../../../styles/sheet.css';

export type SkillOrder = 'alpha' | 'ability';

const SKILL_ORDERS: readonly SkillOrder[] = ['alpha', 'ability'];
const skillOrderKey = (userId: string) => `realm-skill-order:${userId}`;

/** Order of the skill list, remembered per user on this device */
export function useSkillOrder(userId: string): [SkillOrder, (order: SkillOrder) => void] {
  const [order, setOrder] = useState<SkillOrder>('alpha');
  useEffect(() => {
    const stored = typeof localStorage === 'undefined' ? null : localStorage.getItem(skillOrderKey(userId));
    if (stored && (SKILL_ORDERS as readonly string[]).includes(stored)) setOrder(stored as SkillOrder);
  }, [userId]);
  const change = (next: SkillOrder) => {
    setOrder(next);
    try {
      localStorage.setItem(skillOrderKey(userId), next);
    } catch {
      // Private mode or full storage: the order only lasts for this page
    }
  };
  return [order, change];
}

interface AbilitiesTabProps {
  sheet: CharacterSheet;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  lang: string;
  userId: string;
  roller?: Roller;
}

const heading = 'font-serif font-bold text-heading mb-2';

type Detail = { kind: 'check' | 'save'; ability: Ability } | { kind: 'skill'; skill: Skill } | { kind: 'senses' | 'defenses' | 'weaknesses' };
type OnDetail = (detail: Detail) => void;

function SavingThrows({ sheet, labels, dictionary, roller, onDetail }: Omit<AbilitiesTabProps, 'lang' | 'userId'> & { onDetail: OnDetail }) {
  const t = dictionary.characters.sheet;
  const play = dictionary.characters.play;
  const visible = useSearchFilter();
  return (
    <ul className="grid grid-cols-1 sm:grid-cols-3 gap-2">
      {ABILITIES.filter((ability) => visible(searchId.save(ability))).map((ability) => {
        const value = sheet.abilities[ability];
        const inner = (
          <>
            <span className="flex items-center gap-2.5 min-w-0">
              {/* Marker of the frame set (leaf, diamond, star, crystal, ring), shown on proficient saves only */}
              <span className="realm-save-marker" aria-hidden="true" />
              <span className="min-w-0">
                <span className="block truncate">{labels.ability(ability)}</span>
                <SearchAlias id={searchId.save(ability)} />
              </span>
              {value.saveProficient && <span className="sr-only">{t.proficient}</span>}
            </span>
            <span className="realm-num text-xl font-bold">{labels.modifier(value.save)}</span>
          </>
        );
        const className = `realm-save-pill${value.saveProficient ? ' realm-save-pill--proficient' : ''}`;
        return (
          <li key={ability} className="realm-info-host realm-info-host--left">
            <InfoDot label={formatMessage(dictionary.characters.info.details, { name: formatMessage(dictionary.characters.info.saveTitle, { ability: labels.ability(ability) }) })} onClick={() => onDetail({ kind: 'save', ability })} />
            {roller ? (
              <Rollable
                roller={roller}
                kind="save"
                ability={ability}
                label={formatMessage(play.saveLabel, { ability: labels.ability(ability) })}
                modifier={value.save}
                rollLabel={play.roll}
                className={className}
              >
                {inner}
              </Rollable>
            ) : (
              <div className={className}>{inner}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function SkillRow({ skill, sheet, labels, dictionary, roller, showAbility, onDetail }: { skill: Skill; showAbility: boolean; onDetail: OnDetail } & Omit<AbilitiesTabProps, 'lang' | 'userId'>) {
  const play = dictionary.characters.play;
  const value = sheet.skills[skill];
  const tone = value.proficient ? 'text-fg font-semibold' : 'text-fg-muted';
  const inner = (
    <>
      <span>
        {labels.skill(skill)}
        {showAbility && <span className="text-fg-faint font-normal"> ({labels.abilityShort(value.ability)})</span>}
        <SearchAlias id={searchId.skill(skill)} />
      </span>
      <span className="font-mono">{labels.modifier(value.bonus)}</span>
    </>
  );
  const info = <InfoDot label={formatMessage(dictionary.characters.info.details, { name: labels.skill(skill) })} onClick={() => onDetail({ kind: 'skill', skill })} />;
  return (
    <li className="realm-info-host realm-info-host--left realm-info-host--tight">
      {info}
      {roller ? (
        <Rollable roller={roller} kind="skill" ability={value.ability} skill={skill} label={labels.skill(skill)} modifier={value.bonus} rollLabel={play.roll} className={`w-full flex justify-between gap-2 px-1.5 py-0.5 ${tone}`}>
          {inner}
        </Rollable>
      ) : (
        <div className={`flex justify-between gap-2 px-1.5 py-0.5 ${tone}`}>{inner}</div>
      )}
    </li>
  );
}

function Skills({ sheet, labels, dictionary, roller, lang, userId, onDetail }: AbilitiesTabProps & { onDetail: OnDetail }) {
  const t = dictionary.characters.sheet;
  const [order, setOrder] = useSkillOrder(userId);
  const visible = useSearchFilter();
  const all = useMemo(() => [...SKILLS].sort((a, b) => labels.skill(a).localeCompare(labels.skill(b), lang)), [labels, lang]);
  const sorted = all.filter((skill) => visible(searchId.skill(skill)));
  const groups = useMemo(() => {
    const byAbility = new Map<Ability, Skill[]>();
    for (const skill of sorted) {
      const ability = sheet.skills[skill].ability;
      byAbility.set(ability, [...(byAbility.get(ability) ?? []), skill]);
    }
    return ABILITIES.filter((ability) => byAbility.has(ability)).map((ability) => [ability, byAbility.get(ability) ?? []] as const);
  }, [sorted, sheet]);
  if (sorted.length === 0) return null;
  const row = (skill: Skill, showAbility: boolean) => (
    <SkillRow key={skill} skill={skill} sheet={sheet} labels={labels} dictionary={dictionary} roller={roller} showAbility={showAbility} onDetail={onDetail} />
  );

  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <h3 className="font-serif font-bold text-heading">{t.skills}</h3>
        <SegmentedControl
          label={t.skillOrder}
          value={order}
          onChange={setOrder}
          options={[
            { value: 'alpha', label: t.skillOrderAlpha },
            { value: 'ability', label: t.skillOrderAbility },
          ]}
        />
      </div>
      {order === 'alpha' ? (
        // Columns read top to bottom: A to D in the first, on with D in the second
        <ul className="realm-tile realm-ruled-columns p-3 text-xs">{sorted.map((skill) => row(skill, true))}</ul>
      ) : (
        <div className="realm-tile realm-ruled-columns p-3">
          {groups.map(([ability, skills]) => (
            <div key={ability} className="realm-ruled-columns__group">
              <h4 className="text-2xs font-semibold text-fg-muted mb-1">{labels.ability(ability)}</h4>
              <ul className="space-y-1 text-xs">{skills.map((skill) => row(skill, false))}</ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function Facts({ title, icon, children, onOpen }: { title: string; icon: 'eye' | 'shield' | 'warning'; children: ReactNode; onOpen: () => void }) {
  return (
    <section className="realm-tile realm-cover realm-info-host realm-info-host--corner p-3">
      <InfoMarker className="m-1.5" />
      <h3 className="flex items-center gap-2 font-serif font-bold text-heading mb-2">
        <Icon name={icon} className="text-accent" />
        <button type="button" className="realm-cover__open" aria-haspopup="dialog" onClick={onOpen}>
          {title}
        </button>
      </h3>
      <dl className="space-y-1 text-xs">{children}</dl>
    </section>
  );
}

function Fact({ id, term, value }: { id: string; term: string; value: string }) {
  const visible = useSearchFilter();
  if (!visible(id)) return null;
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-fg-muted">
        {term}
        <SearchAlias id={id} />
      </dt>
      <dd className="font-mono font-semibold text-fg text-right">{value}</dd>
    </div>
  );
}

/** Where homebrew traits give Advantage or Disadvantage, one phrase per trait ("on Stealth checks") */
function rollModePhrases(modes: readonly TraitRollMode[], mode: TraitRollMode['mode'], labels: RulesLabels, dictionary: TranslationDictionary, lang: string): string[] {
  const t = dictionary.characters.sheet.rollOn;
  const conditions = dictionary.vocabulary.conditions;
  const list = new Intl.ListFormat(lang, { type: 'conjunction' });
  return modes
    .filter((entry) => entry.mode === mode)
    .map((entry) => {
      if (entry.on === 'skill') return formatMessage(t.skill, { skills: list.format((entry.skills ?? []).map(labels.skill)) });
      if (entry.on === 'save' && entry.against) return formatMessage(t.saveAgainst, { conditions: list.format(entry.against.map((condition) => conditions[condition])) });
      if (entry.on === 'save') return formatMessage(t.save, { abilities: list.format((entry.abilities ?? []).map(labels.ability)) });
      return t[entry.on];
    });
}

/** A term with its lines (traits of the defenses and weaknesses boxes) */
function TraitLines({ term, lines }: { term: string; lines: readonly string[] }) {
  if (lines.length === 0) return null;
  return (
    <div>
      <dt className="text-fg-muted">{term}</dt>
      {lines.map((line, index) => (
        <dd key={`${index}-${line}`} className="text-fg">
          {line}
        </dd>
      ))}
    </div>
  );
}

export default function AbilitiesTab(props: AbilitiesTabProps) {
  const { sheet, labels, dictionary, roller } = props;
  const t = dictionary.characters.sheet;
  const damageTypes = dictionary.vocabulary.damageTypes;
  const feet = (value: number) => formatMeasure(value, 'foot');
  const shows = useSearchModule();
  const facts = (['senses', 'defenses', 'weaknesses'] as const).filter(shows);
  const traits = sheet.traits;
  const advantages = traits ? rollModePhrases(traits.rollModes, 'advantage', labels, dictionary, props.lang) : [];
  const disadvantages = traits ? rollModePhrases(traits.rollModes, 'disadvantage', labels, dictionary, props.lang) : [];
  const drawbacks = (traits?.drawbacks ?? []).map((text) => labels.text(text));
  const senses = sheet.creature?.senses ?? traits?.senses;
  // A stat block's lines are shown as printed: they may name more than their values ("from nonmagical attacks")
  const lines = (keys: readonly MonsterDetail[]) =>
    keys.flatMap((key) => {
      const line = sheet.creature?.details[key];
      return line ? [[dictionary.statBlock.details[key], labels.text(line)] as const] : [];
    });
  const [defenses, weaknesses] = [lines(['resistances', 'immunities']), lines(['vulnerabilities'])];
  const [detail, setDetail] = useState<Detail | null>(null);
  const close = useCallback(() => setDetail(null), []);
  return (
    <div className="space-y-6">
      {shows('checks') && (
        <section>
          <h3 className={heading}>{t.abilityChecks}</h3>
          <AbilityGrid sheet={sheet} labels={labels} roller={roller} dictionary={dictionary} onInfo={(ability) => setDetail({ kind: 'check', ability })} />
        </section>
      )}

      {shows('saves') && (
        <section>
          <h3 className={heading}>{t.savingThrows}</h3>
          <SavingThrows sheet={sheet} labels={labels} dictionary={dictionary} roller={roller} onDetail={setDetail} />
          {(traits?.saveDcs ?? []).length > 0 && (
            <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-xs">
              {(traits?.saveDcs ?? []).map((entry) => (
                <div key={`${labels.text(entry.name)}.${entry.ability}`} className="flex gap-2">
                  <dt className="text-fg-muted">{formatMessage(t.traitSaveDc, { name: labels.text(entry.name) })}</dt>
                  <dd className="text-fg font-semibold">{formatMessage(t.traitSaveDcValue, { dc: entry.dc, ability: labels.ability(entry.ability) })}</dd>
                </div>
              ))}
            </dl>
          )}
        </section>
      )}

      <Skills {...props} onDetail={setDetail} />

      {facts.length > 0 && (
      <div className="grid gap-3 sm:grid-cols-3">
        {shows('senses') && <Facts title={t.senses} icon="eye" onOpen={() => setDetail({ kind: 'senses' })}>
          <Fact id={searchId.sense('perception')} term={t.passivePerception} value={String(sheet.passivePerception)} />
          <Fact id={searchId.sense('insight')} term={t.passiveInsight} value={String(sheet.passiveInsight)} />
          <Fact id={searchId.sense('investigation')} term={t.passiveInvestigation} value={String(sheet.passiveInvestigation)} />
          {sheet.darkvision > 0 && <Fact id={searchId.sense('darkvision')} term={t.darkvision} value={feet(sheet.darkvision)} />}
          {OTHER_SENSES.map((sense) => {
            const range = senses?.[sense];
            return range ? <Fact key={sense} id={searchId.sense(sense)} term={t[sense]} value={feet(range)} /> : null;
          })}
        </Facts>}
        {shows('defenses') && <Facts title={t.defenses} icon="shield" onOpen={() => setDetail({ kind: 'defenses' })}>
          <TraitLines term={t.traitAdvantage} lines={advantages} />
          {defenses.map(([term, line]) => <TraitLines key={term} term={term} lines={[line]} />)}
          {sheet.resistances.length > 0 ? (
            <div>
              <dt className="text-fg-muted">{t.resistances}</dt>
              <dd className="text-fg">{sheet.resistances.map((type) => damageTypes[type as keyof typeof damageTypes] ?? type).join(', ')}</dd>
            </div>
          ) : advantages.length + defenses.length > 0 ? null : (
            <div>
              <dt className="sr-only">{t.resistances}</dt>
              <dd className="text-fg-faint">{t.noDefenses}</dd>
            </div>
          )}
        </Facts>}
        {/* No SRD rule gives player characters damage vulnerabilities; the field stays for the reader */}
        {shows('weaknesses') && <Facts title={t.weaknesses} icon="warning" onOpen={() => setDetail({ kind: 'weaknesses' })}>
          <TraitLines term={t.traitDisadvantage} lines={disadvantages} />
          <TraitLines term={t.drawbacks} lines={drawbacks} />
          {weaknesses.map(([term, line]) => <TraitLines key={term} term={term} lines={[line]} />)}
          {disadvantages.length + drawbacks.length + weaknesses.length === 0 && (
            <div>
              <dt className="sr-only">{t.vulnerabilities}</dt>
              <dd className="text-fg-faint">{t.noWeaknesses}</dd>
            </div>
          )}
        </Facts>}
      </div>
      )}

      <DetailDrawer open={detail !== null} title={detail ? detailTitle(detail, labels, dictionary) : ''} onClose={close} closeLabel={dictionary.ui.close}>
        {detail && <DetailBody detail={detail} sheet={sheet} labels={labels} dictionary={dictionary} />}
      </DetailDrawer>
    </div>
  );
}

function detailTitle(detail: Detail, labels: RulesLabels, dictionary: TranslationDictionary): string {
  const info = dictionary.characters.info;
  const t = dictionary.characters.sheet;
  if (detail.kind === 'check') return formatMessage(info.checkTitle, { ability: labels.ability(detail.ability) });
  if (detail.kind === 'save') return formatMessage(info.saveTitle, { ability: labels.ability(detail.ability) });
  if (detail.kind === 'skill') return labels.skill(detail.skill);
  return t[detail.kind];
}

/** Values first, then what the value is for, then how the roll works */
function DetailBody({ detail, sheet, labels, dictionary }: { detail: Detail; sheet: CharacterSheet; labels: RulesLabels; dictionary: TranslationDictionary }) {
  const info = dictionary.characters.info;
  const t = dictionary.characters.sheet;
  const facts = (rows: [string, string][]) => (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
      {rows.map(([term, value]) => (
        <div key={term} className="contents">
          <dt className="text-fg-muted">{term}</dt>
          <dd className="font-mono font-semibold text-fg">{value}</dd>
        </div>
      ))}
    </dl>
  );
  const text = (value: string) => <p className="text-sm text-fg-secondary">{value}</p>;
  const howTo = (value: string) => (
    <div className="space-y-1 border-t border-line-subtle pt-3">
      <p className="text-2xs font-semibold text-fg-muted">{info.howTo}</p>
      <p className="text-xs text-fg-muted">{value}</p>
    </div>
  );
  const proficiency = (proficient: boolean, expertise = false) => (
    <p className={`text-xs ${proficient ? 'text-accent' : 'text-fg-muted'}`}>{expertise ? info.expertise : proficient ? info.proficient : info.untrained}</p>
  );
  let body: ReactNode;
  if (detail.kind === 'check') {
    const value = sheet.abilities[detail.ability];
    body = (
      <>
        {facts([[info.score, String(value.score)], [info.modifier, labels.modifier(value.modifier)]])}
        {text(info.checks[detail.ability])}
        {howTo(info.checks.intro)}
      </>
    );
  } else if (detail.kind === 'save') {
    const value = sheet.abilities[detail.ability];
    body = (
      <>
        {facts([[info.bonus, labels.modifier(value.save)]])}
        {proficiency(value.saveProficient)}
        {text(info.saves[detail.ability])}
        {howTo(info.saves.intro)}
      </>
    );
  } else if (detail.kind === 'skill') {
    const value = sheet.skills[detail.skill];
    body = (
      <>
        {facts([[info.bonus, labels.modifier(value.bonus)], [info.basedOn, labels.ability(value.ability)]])}
        {proficiency(value.proficient, value.expertise)}
        {text(info.skills[detail.skill])}
        {howTo(info.checks.intro)}
      </>
    );
  } else if (detail.kind === 'senses') {
    body = (
      <>
        {facts([
          [t.passivePerception, String(sheet.passivePerception)],
          [t.passiveInsight, String(sheet.passiveInsight)],
          [t.passiveInvestigation, String(sheet.passiveInvestigation)],
          ...(sheet.darkvision > 0 ? [[t.darkvision, formatMeasure(sheet.darkvision, 'foot')] as [string, string]] : []),
        ])}
        {text(info.senses.perception)}
        {text(info.senses.insight)}
        {text(info.senses.investigation)}
        {sheet.darkvision > 0 && text(info.senses.darkvision)}
        {howTo(info.senses.intro)}
      </>
    );
  } else {
    body = text(detail.kind === 'defenses' ? info.defenses : info.weaknesses);
  }
  return <div className="space-y-3">{body}</div>;
}
