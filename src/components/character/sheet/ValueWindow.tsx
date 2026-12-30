/**
 * What a value of the "Rolls" tab means (redesign, stage 6): how it is made
 * up, what changes its roll right now, what it is for and how the roll
 * works, with the roll itself below. For a whole list every value with what
 * it is for (touch screens).
 */
import type { ReactNode } from 'react';
import Button from '../../base/Button';
import DetailDrawer from '../../base/DetailDrawer';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/sheetInfo';
import '../../../i18n/parts/valueInfo';
import type { CharacterSheet } from '../../../lib/rules/srd521/types';
import { ABILITIES, SKILLS, type Ability, type Skill } from '../../../lib/srd/schema';
import { compareLabels } from '../../../lib/ui/collate';
import { formatMessage } from '../../../lib/ui/format';
import { formatMeasure } from '../../../lib/ui/units';
import type { Roller } from '../../play/useRoller';
import type { RulesLabels } from '../labels';
import StatFacts, { type StatFact } from './StatFacts';
import '../../../styles/sheet.css';

export type ValueDetail = { kind: 'check' | 'save'; ability: Ability } | { kind: 'skill'; skill: Skill } | { kind: 'checks' | 'saves' | 'skills' | 'senses' | 'defenses' | 'weaknesses' };

interface ValueWindowProps {
  detail: ValueDetail;
  sheet: CharacterSheet;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  roller?: Roller;
  onClose: () => void;
}

/** Skills whose passive value the sheet has */
const passiveOf = (sheet: CharacterSheet, skill: Skill): number | null =>
  skill === 'perception' ? sheet.passivePerception : skill === 'insight' ? sheet.passiveInsight : skill === 'investigation' ? sheet.passiveInvestigation : null;

export default function ValueWindow({ detail, sheet, labels, dictionary, roller, onClose }: ValueWindowProps) {
  const info = dictionary.sheetInfo;
  const long = dictionary.valueInfo;
  const t = dictionary.characters.sheet;
  const play = dictionary.characters.play;
  const text = (value: string) => <p className="text-sm text-fg-secondary">{value}</p>;
  const howTo = (value: string) => (
    <div className="space-y-1">
      <h3 className="realm-sheet-title">{info.howTo}</h3>
      <p className="text-sm text-fg-secondary">{value}</p>
    </div>
  );
  /** How a bonus is made up; what neither the ability nor training explains comes from traits and items */
  const madeUp = (ability: Ability, bonus: number, trained: boolean, expertise = false): StatFact[] => {
    const { score, modifier } = sheet.abilities[ability];
    const training = trained && !sheet.creature ? sheet.proficiencyBonus * (expertise ? 2 : 1) : 0;
    const other = bonus - modifier - training;
    return [
      [`${labels.ability(ability)} ${score}`, labels.modifier(modifier)],
      ...(training > 0 ? [[t.proficiency, labels.modifier(training), expertise ? info.expertise : info.proficient] as const] : []),
      ...(other !== 0 ? [[info.otherBonus, labels.modifier(other)] as const] : []),
    ];
  };
  const facts = (rows: readonly StatFact[]) => (
    <section className="space-y-2">
      <h3 className="realm-sheet-title">{info.madeUp}</h3>
      <StatFacts rows={rows} />
    </section>
  );
  /** Every value of a list with what it is for */
  const each = (rows: { name: string; value: string; about: string }[], intro: string) => (
    <>
      {text(intro)}
      <StatFacts rows={rows.map((row) => [row.name, row.value, row.about])} />
    </>
  );

  let title: string;
  let value: string | null = null;
  let body: ReactNode;
  /** The roll the window can make */
  let roll: { run: (roller: Roller) => void; change: string | undefined } | null = null;
  if (detail.kind === 'check') {
    const { ability } = detail;
    const { modifier } = sheet.abilities[ability];
    title = formatMessage(info.checkTitle, { ability: labels.ability(ability) });
    value = labels.modifier(modifier);
    roll = { run: (by) => by.d20('check', formatMessage(play.checkLabel, { ability: labels.ability(ability) }), modifier, ability), change: roller?.changes?.('check', ability) };
    body = (
      <>
        {text(long.checks[ability])}
        {facts(madeUp(ability, modifier, false))}
        {howTo(long.checks.intro)}
      </>
    );
  } else if (detail.kind === 'save') {
    const { ability } = detail;
    const { save, saveProficient } = sheet.abilities[ability];
    title = formatMessage(info.saveTitle, { ability: labels.ability(ability) });
    value = labels.modifier(save);
    roll = { run: (by) => by.d20('save', formatMessage(play.saveLabel, { ability: labels.ability(ability) }), save, ability), change: roller?.changes?.('save', ability) };
    body = (
      <>
        {text(long.saves[ability])}
        {facts(madeUp(ability, save, saveProficient))}
        {howTo(long.saves.intro)}
      </>
    );
  } else if (detail.kind === 'skill') {
    const { skill } = detail;
    const { ability, bonus, proficient, expertise } = sheet.skills[skill];
    const passive = passiveOf(sheet, skill);
    title = labels.skill(skill);
    value = labels.modifier(bonus);
    roll = { run: (by) => by.d20('skill', labels.skill(skill), bonus, ability, skill), change: roller?.changes?.('skill', ability, skill) };
    body = (
      <>
        {text(long.skills[skill])}
        {facts([...madeUp(ability, bonus, proficient, expertise), ...(passive !== null ? [[info.passive, String(passive)] as const] : [])])}
        {howTo(long.checks.intro)}
      </>
    );
  } else if (detail.kind === 'checks') {
    title = t.abilityChecks;
    body = each(ABILITIES.map((ability) => ({ name: labels.ability(ability), value: labels.modifier(sheet.abilities[ability].modifier), about: long.checks[ability] })), long.checks.intro);
  } else if (detail.kind === 'saves') {
    title = t.savingThrows;
    body = each(ABILITIES.map((ability) => ({ name: labels.ability(ability), value: labels.modifier(sheet.abilities[ability].save), about: long.saves[ability] })), long.saves.intro);
  } else if (detail.kind === 'skills') {
    title = t.skills;
    body = each([...SKILLS].map((skill) => ({ name: labels.skill(skill), value: labels.modifier(sheet.skills[skill].bonus), about: long.skills[skill] })).sort((a, b) => compareLabels(a.name, b.name)), long.checks.intro);
  } else if (detail.kind === 'senses') {
    title = t.senses;
    body = (
      <>
        <StatFacts
          rows={[
            [t.passivePerception, String(sheet.passivePerception), long.senses.perception],
            [t.passiveInsight, String(sheet.passiveInsight), long.senses.insight],
            [t.passiveInvestigation, String(sheet.passiveInvestigation), long.senses.investigation],
            ...(sheet.darkvision > 0 ? [[t.darkvision, formatMeasure(sheet.darkvision, 'foot'), long.senses.darkvision] as const] : []),
          ]}
        />
        {howTo(long.senses.intro)}
      </>
    );
  } else {
    title = t[detail.kind];
    body = text(detail.kind === 'defenses' ? long.defenses : long.weaknesses);
  }

  return (
    <DetailDrawer
      open
      title={value ? `${title} ${value}` : title}
      onClose={onClose}
      closeLabel={dictionary.ui.close}
      footer={
        roller && roll ? (
          <Button
            variant="primary"
            fullWidth
            onClick={() => {
              onClose();
              roll.run(roller);
            }}
          >
            {info.roll}
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-4">
        {roll?.change && <p className="text-sm font-semibold text-warning">{roll.change}</p>}
        {body}
      </div>
    </DetailDrawer>
  );
}
