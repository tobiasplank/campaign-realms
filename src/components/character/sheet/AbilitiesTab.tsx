/**
 * "Rolls" tab (redesign, stage 6): ability checks, skills in alphabetical
 * order or grouped by ability (a device setting) and saving throws on the
 * left; what is at hand, senses with passive values, defenses and weaknesses
 * on the right, one column on narrow screens. Each value has its rules
 * explanation in the detail drawer: a small "i" on rolling values with a
 * mouse, one "i" per list for all of its values on touch screens.
 */
import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import DetailDrawer from '../../base/DetailDrawer';
import InfoDot, { InfoMarker } from './InfoDot';
import SegmentedControl from '../../base/SegmentedControl';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/vocabulary';
import '../../../i18n/parts/sheetInfo';
import { later } from '../../base/Later';
import { ABILITIES, SKILLS, type Ability, type MonsterDetail, type Skill } from '../../../lib/srd/schema';
import type { CharacterPlayState } from '../../../lib/play/state';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { CharacterSheet } from '../../../lib/rules/srd521/types';
import { compareLabels } from '../../../lib/ui/collate';
import { formatMessage } from '../../../lib/ui/format';
import type { Roller } from '../../play/useRoller';
import { AbilityGrid, Rollable } from '../CharacterSheetView';
import type { RulesLabels } from '../labels';
import type { OpenEntry } from './AtHand';
import SearchAlias from './SearchAlias';
import { searchId, useSearchFilter, useSearching, useSearchModule } from './searchContext';
import { formatMeasure } from '../../../lib/ui/units';
import { OTHER_SENSES, type TraitRollMode } from '../../../lib/rules/srd521/grantEffects';
import '../../../styles/play.css';
import '../../../styles/sheet.css';

const AtHand = later(() => import('./AtHand'));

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
  /** What is at hand, on sheets that are played */
  hand?: { content: RulesContent; state: CharacterPlayState; onOpen: OpenEntry };
}

type Detail = { kind: 'check' | 'save'; ability: Ability } | { kind: 'skill'; skill: Skill } | { kind: 'checks' | 'saves' | 'skills' | 'senses' | 'defenses' | 'weaknesses' };
type OnDetail = (detail: Detail) => void;
type ListProps = Pick<AbilitiesTabProps, 'sheet' | 'labels' | 'dictionary' | 'roller'> & { onDetail: OnDetail };

/** Heading of a list, with one "i" for all of its values where no mouse shows theirs */
function Title({ children, about, onAbout, marks }: { children: string; about: string; onAbout: () => void; /** What the dots before the names mean */ marks?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <h3 className="realm-sheet-title">{children}</h3>
      <span className="flex items-center gap-2 text-2xs text-fg-muted">
        {marks && (
          <span className="flex items-center gap-2" aria-hidden="true">
            <span className="realm-sheet-dot" />
            {marks}
          </span>
        )}
        <InfoDot label={about} onClick={onAbout} className="realm-info-dot--list" />
      </span>
    </div>
  );
}

/** Two columns, filled from top to bottom */
const rowsOf = (count: number) => ({ '--rows': Math.ceil(count / 2) }) as CSSProperties;
const endsColumn = (index: number, count: number) => index === count - 1 || index === Math.ceil(count / 2) - 1;

/** One value of a list: the name, with a dot when it is trained, and the modifier */
function ValueRow({ name, note, alias, value, trained, trainedLabel, about, onAbout, end, roll }: {
  name: string;
  note?: string;
  alias: string;
  value: string;
  trained: boolean;
  trainedLabel: string;
  about: string;
  onAbout: () => void;
  /** The last of its column: no line below it */
  end?: boolean;
  /** Wraps the row into what rolls it */
  roll?: (className: string, inner: ReactNode) => ReactNode;
}) {
  const inner = (
    <>
      {trained && <span className="realm-sheet-dot" aria-hidden="true" />}
      <span className="min-w-0 hyphens-auto">
        {name}
        {note && <span className="realm-sheet-value__note font-normal text-fg-muted"> ({note})</span>}
        <SearchAlias id={alias} />
        {trained && <span className="sr-only">, {trainedLabel}</span>}
      </span>
      <span className="realm-num text-lg font-semibold">{value}</span>
    </>
  );
  const className = `realm-sheet-value${trained ? ' font-bold' : ''}`;
  return (
    <li className="realm-info-host realm-info-host--left realm-info-host--row" data-end={end || undefined}>
      <InfoDot label={about} onClick={onAbout} />
      {roll ? roll(className, inner) : <div className={className}>{inner}</div>}
    </li>
  );
}

function SavingThrows({ sheet, labels, dictionary, roller, onDetail }: ListProps) {
  const info = dictionary.sheetInfo;
  const play = dictionary.characters.play;
  const visible = useSearchFilter();
  const shown = ABILITIES.filter((ability) => visible(searchId.save(ability)));
  return (
    <ul className="realm-surface realm-sheet-values realm-sheet-values--rows" style={rowsOf(shown.length)}>
      {shown.map((ability, index) => {
        const value = sheet.abilities[ability];
        return (
          <ValueRow
            key={ability}
            end={endsColumn(index, shown.length)}
            name={labels.ability(ability)}
            alias={searchId.save(ability)}
            value={labels.modifier(value.save)}
            trained={value.saveProficient}
            trainedLabel={dictionary.characters.sheet.proficient}
            about={formatMessage(info.details, { name: formatMessage(info.saveTitle, { ability: labels.ability(ability) }) })}
            onAbout={() => onDetail({ kind: 'save', ability })}
            roll={
              roller &&
              ((className, inner) => (
                <Rollable roller={roller} kind="save" ability={ability} label={formatMessage(play.saveLabel, { ability: labels.ability(ability) })} modifier={value.save} rollLabel={play.roll} className={className}>
                  {inner}
                </Rollable>
              ))
            }
          />
        );
      })}
    </ul>
  );
}

function SkillRow({ skill, sheet, labels, dictionary, roller, showAbility, end, onDetail }: { skill: Skill; showAbility: boolean; end: boolean } & ListProps) {
  const play = dictionary.characters.play;
  const value = sheet.skills[skill];
  return (
    <ValueRow
      end={end}
      name={labels.skill(skill)}
      note={showAbility ? labels.abilityShort(value.ability) : undefined}
      alias={searchId.skill(skill)}
      value={labels.modifier(value.bonus)}
      trained={value.proficient}
      trainedLabel={dictionary.characters.sheet.proficient}
      about={formatMessage(dictionary.sheetInfo.details, { name: labels.skill(skill) })}
      onAbout={() => onDetail({ kind: 'skill', skill })}
      roll={
        roller &&
        ((className, inner) => (
          <Rollable roller={roller} kind="skill" ability={value.ability} skill={skill} label={labels.skill(skill)} modifier={value.bonus} rollLabel={play.roll} className={className}>
            {inner}
          </Rollable>
        ))
      }
    />
  );
}

function Skills({ sheet, labels, dictionary, roller, lang, userId, onDetail }: ListProps & Pick<AbilitiesTabProps, 'lang' | 'userId'>) {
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
  const row = (skill: Skill, showAbility: boolean, end: boolean) => (
    <SkillRow key={skill} skill={skill} sheet={sheet} labels={labels} dictionary={dictionary} roller={roller} showAbility={showAbility} end={end} onDetail={onDetail} />
  );

  return (
    <section>
      <Title about={formatMessage(dictionary.sheetInfo.details, { name: t.skills })} onAbout={() => onDetail({ kind: 'skills' })} marks={t.trained}>
        {t.skills}
      </Title>
      {order === 'alpha' ? (
        // Columns read top to bottom: A to H in the first, on in the second
        <ul className="realm-surface realm-sheet-values realm-sheet-values--rows" style={rowsOf(sorted.length)}>
          {sorted.map((skill, index) => row(skill, true, endsColumn(index, sorted.length)))}
        </ul>
      ) : (
        <div className="realm-surface realm-sheet-values realm-sheet-values--groups">
          {groups.map(([ability, skills]) => (
            <div key={ability} className="realm-sheet-values__group">
              <h4 className="text-2xs text-fg-muted">{labels.ability(ability)}</h4>
              <ul>{skills.map((skill, index) => row(skill, false, index === skills.length - 1))}</ul>
            </div>
          ))}
        </div>
      )}
      <div className="mt-1 flex flex-wrap items-center gap-x-3 text-2xs text-fg-muted">
        <span aria-hidden="true">{t.sorted}</span>
        <SegmentedControl
          className="realm-sheet-sort"
          label={t.skillOrder}
          value={order}
          onChange={setOrder}
          options={[
            { value: 'alpha', label: t.skillOrderAlpha },
            { value: 'ability', label: t.skillOrderAbility },
          ]}
        />
      </div>
    </section>
  );
}

function Facts({ title, children, onOpen }: { title: string; children: ReactNode; onOpen: () => void }) {
  return (
    <section className="realm-cover realm-info-host realm-info-host--corner realm-sheet-facts">
      <InfoMarker />
      <h3 className="realm-sheet-title">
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
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
      <dt className="text-fg-secondary">
        {term}
        <SearchAlias id={id} />
      </dt>
      <dd className="realm-num font-semibold text-fg">{value}</dd>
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
  const { sheet, labels, dictionary, roller, hand } = props;
  const searching = useSearching();
  const t = dictionary.characters.sheet;
  const damageTypes = dictionary.vocabulary.damageTypes;
  const feet = (value: number) => formatMeasure(value, 'foot');
  const shows = useSearchModule();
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
  const about = (name: string) => formatMessage(dictionary.sheetInfo.details, { name });
  const list = { sheet, labels, dictionary, roller, onDetail: setDetail };
  return (
    <>
    <div className="realm-sheet-columns">
      <div className="realm-sheet-column">
      {shows('checks') && (
        <section>
          <Title about={about(t.abilityChecks)} onAbout={() => setDetail({ kind: 'checks' })}>
            {t.abilityChecks}
          </Title>
          <AbilityGrid sheet={sheet} labels={labels} roller={roller} dictionary={dictionary} onInfo={(ability) => setDetail({ kind: 'check', ability })} />
        </section>
      )}

      <Skills {...list} lang={props.lang} userId={props.userId} />

      {shows('saves') && (
        <section>
          <Title about={about(t.savingThrows)} onAbout={() => setDetail({ kind: 'saves' })} marks={t.trained}>
            {t.savingThrows}
          </Title>
          <SavingThrows {...list} />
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
      </div>

      <div className="realm-sheet-column">
        {hand && !searching && <AtHand sheet={sheet} labels={labels} dictionary={dictionary} content={hand.content} state={hand.state} onOpen={hand.onOpen} />}
        {shows('senses') && <Facts title={t.senses} onOpen={() => setDetail({ kind: 'senses' })}>
          <Fact id={searchId.sense('perception')} term={t.passivePerception} value={String(sheet.passivePerception)} />
          <Fact id={searchId.sense('insight')} term={t.passiveInsight} value={String(sheet.passiveInsight)} />
          <Fact id={searchId.sense('investigation')} term={t.passiveInvestigation} value={String(sheet.passiveInvestigation)} />
          {sheet.darkvision > 0 && <Fact id={searchId.sense('darkvision')} term={t.darkvision} value={feet(sheet.darkvision)} />}
          {OTHER_SENSES.map((sense) => {
            const range = senses?.[sense];
            return range ? <Fact key={sense} id={searchId.sense(sense)} term={t[sense]} value={feet(range)} /> : null;
          })}
        </Facts>}
        {shows('defenses') && <Facts title={t.defenses} onOpen={() => setDetail({ kind: 'defenses' })}>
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
        {shows('weaknesses') && <Facts title={t.weaknesses} onOpen={() => setDetail({ kind: 'weaknesses' })}>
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
    </div>

      <DetailDrawer open={detail !== null} title={detail ? detailTitle(detail, labels, dictionary) : ''} onClose={close} closeLabel={dictionary.ui.close}>
        {detail && <DetailBody detail={detail} sheet={sheet} labels={labels} dictionary={dictionary} />}
      </DetailDrawer>
    </>
  );
}

function detailTitle(detail: Detail, labels: RulesLabels, dictionary: TranslationDictionary): string {
  const info = dictionary.sheetInfo;
  const t = dictionary.characters.sheet;
  if (detail.kind === 'check') return formatMessage(info.checkTitle, { ability: labels.ability(detail.ability) });
  if (detail.kind === 'save') return formatMessage(info.saveTitle, { ability: labels.ability(detail.ability) });
  if (detail.kind === 'skill') return labels.skill(detail.skill);
  if (detail.kind === 'checks') return t.abilityChecks;
  if (detail.kind === 'saves') return t.savingThrows;
  return t[detail.kind];
}

/** Values first, then what the value is for, then how the roll works */
function DetailBody({ detail, sheet, labels, dictionary }: { detail: Detail; sheet: CharacterSheet; labels: RulesLabels; dictionary: TranslationDictionary }) {
  const info = dictionary.sheetInfo;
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
  /** Every value of a list with what it is for (touch screens) */
  const each = (rows: { name: string; value: string; about: string }[], intro: string) => (
    <>
      <p className="text-xs text-fg-muted">{intro}</p>
      {rows.map((row) => (
        <div key={row.name}>
          <p className="flex justify-between gap-3 text-sm font-semibold text-fg">
            {row.name}
            <span className="realm-num">{row.value}</span>
          </p>
          <p className="text-xs text-fg-secondary">{row.about}</p>
        </div>
      ))}
    </>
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
  } else if (detail.kind === 'checks') {
    body = each(ABILITIES.map((ability) => ({ name: labels.ability(ability), value: labels.modifier(sheet.abilities[ability].modifier), about: info.checks[ability] })), info.checks.intro);
  } else if (detail.kind === 'saves') {
    body = each(ABILITIES.map((ability) => ({ name: labels.ability(ability), value: labels.modifier(sheet.abilities[ability].save), about: info.saves[ability] })), info.saves.intro);
  } else if (detail.kind === 'skills') {
    body = each([...SKILLS].map((skill) => ({ name: labels.skill(skill), value: labels.modifier(sheet.skills[skill].bonus), about: info.skills[skill] })).sort((a, b) => compareLabels(a.name, b.name)), info.checks.intro);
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
