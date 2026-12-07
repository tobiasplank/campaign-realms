/**
 * "Rolls" tab: ability checks, saving throws as wide pills (three per row),
 * skills in alphabetical order or grouped by ability (a device setting),
 * senses with passive values, movement and defenses.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import Icon from '../../base/Icon';
import SegmentedControl from '../../base/SegmentedControl';
import type { TranslationDictionary } from '../../../i18n/en';
import { ABILITIES, SKILLS, type Ability, type Skill, SPEED_MODES } from '../../../lib/srd/schema';
import type { CharacterSheet } from '../../../lib/rules/srd521/types';
import { formatMessage } from '../../../lib/ui/format';
import type { Roller } from '../../play/useRoller';
import { AbilityGrid, Rollable } from '../CharacterSheetView';
import type { RulesLabels } from '../labels';
import SearchAlias from './SearchAlias';
import { searchId, useSearchFilter, useSearchModule } from './searchContext';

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

function SavingThrows({ sheet, labels, dictionary, roller }: Omit<AbilitiesTabProps, 'lang' | 'userId'>) {
  const t = dictionary.characters.sheet;
  const play = dictionary.characters.play;
  const visible = useSearchFilter();
  return (
    <ul className="grid grid-cols-1 sm:grid-cols-3 gap-2">
      {ABILITIES.filter((ability) => visible(searchId.save(ability))).map((ability) => {
        const value = sheet.abilities[ability];
        const inner = (
          <>
            <span className="flex items-center gap-2 min-w-0">
              <span className="min-w-0">
                <span className="block truncate">{labels.ability(ability)}</span>
                <SearchAlias id={searchId.save(ability)} />
              </span>
              {value.saveProficient && <Icon name="check-circle" className="text-accent shrink-0" label={t.proficient} />}
            </span>
            <span className="font-mono text-lg font-semibold">{labels.modifier(value.save)}</span>
          </>
        );
        const className = `realm-save-pill${value.saveProficient ? ' realm-save-pill--proficient' : ''}`;
        return (
          <li key={ability}>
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

function SkillRow({ skill, sheet, labels, dictionary, roller, showAbility }: { skill: Skill; showAbility: boolean } & Omit<AbilitiesTabProps, 'lang' | 'userId'>) {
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
  return roller ? (
    <li>
      <Rollable roller={roller} kind="skill" ability={value.ability} label={labels.skill(skill)} modifier={value.bonus} rollLabel={play.roll} className={`w-full flex justify-between gap-2 px-1.5 py-0.5 ${tone}`}>
        {inner}
      </Rollable>
    </li>
  ) : (
    <li className={`flex justify-between gap-2 px-1.5 py-0.5 ${tone}`}>{inner}</li>
  );
}

function Skills({ sheet, labels, dictionary, roller, lang, userId }: AbilitiesTabProps) {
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
    <SkillRow key={skill} skill={skill} sheet={sheet} labels={labels} dictionary={dictionary} roller={roller} showAbility={showAbility} />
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
        <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2 text-xs">{sorted.map((skill) => row(skill, true))}</ul>
      ) : (
        <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
          {groups.map(([ability, skills]) => (
            <div key={ability}>
              <h4 className="text-2xs font-semibold text-fg-muted mb-1">{labels.ability(ability)}</h4>
              <ul className="space-y-1 text-xs">{skills.map((skill) => row(skill, false))}</ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function Facts({ title, icon, children }: { title: string; icon: 'eye' | 'footprints' | 'shield'; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-line-subtle bg-surface-sunken/60 p-3">
      <h3 className="flex items-center gap-2 font-serif font-bold text-heading mb-2">
        <Icon name={icon} className="text-accent" />
        {title}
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

export default function AbilitiesTab(props: AbilitiesTabProps) {
  const { sheet, labels, dictionary, roller } = props;
  const t = dictionary.characters.sheet;
  const rules = dictionary.rules;
  const damageTypes = dictionary.contentWizard.vocabulary.damageTypes;
  const feet = (value: number) => formatMessage(t.feet, { value });
  const shows = useSearchModule();
  const facts = (['senses', 'movement', 'defenses'] as const).filter(shows);
  return (
    <div className="space-y-6">
      {shows('checks') && (
        <section>
          <h3 className={heading}>{t.abilityChecks}</h3>
          <AbilityGrid sheet={sheet} labels={labels} roller={roller} dictionary={dictionary} />
        </section>
      )}

      {shows('saves') && (
        <section>
          <h3 className={heading}>{t.savingThrows}</h3>
          <SavingThrows sheet={sheet} labels={labels} dictionary={dictionary} roller={roller} />
        </section>
      )}

      <Skills {...props} />

      {facts.length > 0 && (
      <div className="grid gap-3 sm:grid-cols-3">
        {shows('senses') && <Facts title={t.senses} icon="eye">
          <Fact id={searchId.sense('perception')} term={t.passivePerception} value={String(sheet.passivePerception)} />
          <Fact id={searchId.sense('insight')} term={t.passiveInsight} value={String(sheet.passiveInsight)} />
          <Fact id={searchId.sense('investigation')} term={t.passiveInvestigation} value={String(sheet.passiveInvestigation)} />
          {sheet.darkvision > 0 && <Fact id={searchId.sense('darkvision')} term={t.darkvision} value={feet(sheet.darkvision)} />}
        </Facts>}
        {shows('movement') && <Facts title={t.movement} icon="footprints">
          <Fact id={searchId.movement('walk')} term={t.walk} value={feet(sheet.speed)} />
          {SPEED_MODES.map((mode) => {
            const value = sheet.speeds[mode];
            return value !== undefined ? <Fact key={mode} id={searchId.movement(mode)} term={dictionary.contentWizard.creature.modes[mode]} value={feet(value)} /> : null;
          })}
          {sheet.size && <Fact id={searchId.movement('size')} term={t.size} value={rules.sizes[sheet.size]} />}
        </Facts>}
        {shows('defenses') && <Facts title={t.defenses} icon="shield">
          {sheet.resistances.length > 0 ? (
            <div>
              <dt className="text-fg-muted">{t.resistances}</dt>
              <dd className="text-fg">{sheet.resistances.map((type) => damageTypes[type as keyof typeof damageTypes] ?? type).join(', ')}</dd>
            </div>
          ) : (
            <div>
              <dt className="sr-only">{t.resistances}</dt>
              <dd className="text-fg-faint">{t.noDefenses}</dd>
            </div>
          )}
        </Facts>}
      </div>
      )}
    </div>
  );
}
