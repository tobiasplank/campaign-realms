/**
 * Tool proficiencies and starting equipment options of classes and
 * backgrounds in the content wizard (src/lib/campaignContent/optionDrafts.ts):
 * fixed tools, tool choices from item groups, and options "(A) ... or (B) ..."
 * with items, items of a group and coins.
 */
import Button from '../../base/Button';
import Checkbox from '../../base/Checkbox';
import ComboboxField, { type ComboboxOption } from '../../base/ComboboxField';
import NumberField from '../../base/NumberField';
import { EditRows, FieldPart } from './FormParts';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/content';
import type { CampaignLibrary } from '../../../lib/campaignContent/library';
import type { SrdIndexEntry } from '../../../lib/campaignContent/resolve';
import type { StatBlockChoices } from './statBlockRefs';
import { formatMessage } from '../../../lib/ui/format';
import { ITEM_GROUPS, type EquipmentEntry, type ItemGroup } from '../../../lib/srd/schema';
import {
  MAX_EQUIPMENT_LINES,
  MAX_EQUIPMENT_OPTIONS,
  MAX_FIXED_TOOLS,
  MAX_TOOL_CHOICES,
  optionKey,
  type EquipmentOptionForm,
  type GearProblem,
  type ToolsForm,
} from '../../../lib/campaignContent/optionDrafts';

export interface GearChoices {
  /** Every item the campaign keeps (SRD and campaign items) */
  items: readonly ComboboxOption[];
  /** Items that are tools */
  tools: readonly ComboboxOption[];
  /** Label of a reference that is not among the options */
  labelOf: (value: string) => string | null;
}

/** Tools are SRD items of the category "tool" and campaign items used as tools */
export function gearChoices(srd: readonly SrdIndexEntry[], library: CampaignLibrary | null, refs: StatBlockChoices): GearChoices {
  const toolRefs = new Set([
    ...srd.filter((entry) => entry.kind === 'item' && entry.facts.category === 'tool').map((entry) => entry.slug),
    ...(library?.entries ?? [])
      .filter((entry) => {
        const item = entry.payload.data;
        const use = item.use;
        return entry.kind === 'item' && (item.tool !== undefined || (typeof use === 'object' && use !== null && 'category' in use && use.category === 'tool'));
      })
      .map((entry) => `campaign:${entry.handle.id}@${entry.handle.revision}`),
  ]);
  return { items: refs.items, tools: refs.items.filter((option) => toolRefs.has(option.value)), labelOf: refs.names.name };
}

interface ComboProps {
  label: string;
  options: readonly ComboboxOption[];
  value: readonly string[];
  onChange: (value: string[]) => void;
  max: number;
  choices: GearChoices;
  dictionary: TranslationDictionary;
}

/** An item or group picker with the wizard's search texts */
export function Combo({ label, options, value, onChange, max, choices, dictionary }: ComboProps) {
  const t = dictionary.contentWizard.creature;
  return (
    <ComboboxField
      label={label}
      options={options}
      value={value}
      onChange={onChange}
      labelOf={choices.labelOf}
      searchLabel={formatMessage(t.choose, { field: label })}
      placeholder={t.searchPlaceholder}
      clearLabel={t.clearSearch}
      removeLabel={t.removeValue}
      noMatches={t.noMatches}
      max={max}
    />
  );
}

const groupOptions = (dictionary: TranslationDictionary): ComboboxOption[] => ITEM_GROUPS.map((group) => ({ value: group, label: dictionary.rules.itemGroups[group] }));
const asGroups = (values: readonly string[]): ItemGroup[] => ITEM_GROUPS.filter((group) => values.includes(group));

export function ToolProficiencyFields({ tools, onChange, choices, dictionary }: { tools: ToolsForm; onChange: (tools: ToolsForm) => void; choices: GearChoices; dictionary: TranslationDictionary }) {
  const t = dictionary.contentWizard.gear;
  const setChoice = (index: number, patch: Partial<ToolsForm['choices'][number]>) =>
    onChange({ ...tools, choices: tools.choices.map((choice, at) => (at === index ? { ...choice, ...patch } : choice)) });
  return (
    <FieldPart title={t.tools} hint={t.toolChoicesHint}>
      <Combo label={t.toolsFixed} options={choices.tools} value={tools.fixed} onChange={(fixed) => onChange({ ...tools, fixed })} max={MAX_FIXED_TOOLS} choices={choices} dictionary={dictionary} />
      {tools.choices.map((choice, index) => (
        <div key={index} className="realm-surface space-y-3 p-4">
          <div className="grid gap-3 sm:grid-cols-[8rem_minmax(0,1fr)] sm:items-start">
            <NumberField label={t.choiceCount} value={choice.count} min={1} max={10} onChange={(count) => count !== null && setChoice(index, { count })} />
            <Combo
              label={t.choiceGroups}
              options={groupOptions(dictionary)}
              value={choice.groups}
              onChange={(groups) => setChoice(index, { groups: asGroups(groups) })}
              max={ITEM_GROUPS.length}
              choices={choices}
              dictionary={dictionary}
            />
          </div>
          <Button variant="ghost" size="sm" onClick={() => onChange({ ...tools, choices: tools.choices.filter((_, at) => at !== index) })}>
            {t.removeChoice}
          </Button>
        </div>
      ))}
      {tools.choices.length < MAX_TOOL_CHOICES && (
        <Button variant="ghost" icon="plus" onClick={() => onChange({ ...tools, choices: [...tools.choices, { count: 1, groups: [] }] })}>
          {t.addToolChoice}
        </Button>
      )}
    </FieldPart>
  );
}

export function StartingEquipmentFields({
  equipment,
  onChange,
  tools,
  choices,
  dictionary,
}: {
  equipment: EquipmentOptionForm[];
  onChange: (equipment: EquipmentOptionForm[]) => void;
  tools: ToolsForm;
  choices: GearChoices;
  dictionary: TranslationDictionary;
}) {
  const t = dictionary.contentWizard.gear;
  const setOption = (index: number, patch: Partial<EquipmentOptionForm>) => onChange(equipment.map((option, at) => (at === index ? { ...option, ...patch } : option)));
  const setLine = (index: number, line: number, entry: EquipmentEntry) =>
    setOption(index, { items: equipment[index].items.map((current, at) => (at === line ? entry : current)) });
  const removeLine = (index: number, line: number) => setOption(index, { items: equipment[index].items.filter((_, at) => at !== line) });
  const addLine = (index: number, entry: EquipmentEntry) => setOption(index, { items: [...equipment[index].items, entry] });

  return (
    <FieldPart title={t.equipment} hint={t.equipmentHint}>
      {equipment.map((option, index) => {
        const letter = optionKey(index).toUpperCase();
        return (
          <div key={index} className="realm-surface space-y-4 p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="font-serif text-lg font-medium text-heading">{formatMessage(t.option, { letter })}</p>
              {equipment.length > 1 && (
                <Button variant="ghost" size="sm" onClick={() => onChange(equipment.filter((_, at) => at !== index))}>
                  {formatMessage(t.removeOption, { letter })}
                </Button>
              )}
            </div>
            <EditRows
              label={formatMessage(t.option, { letter })}
              rows={option.items.map((entry) => ({
                name: 'item' in entry ? (entry.item ? (choices.labelOf(entry.item) ?? entry.item) : t.nothingChosen) : entry.groups.map((group) => dictionary.rules.itemGroups[group]).join(', ') || t.nothingChosen,
                detail: [entry.quantity > 1 ? `${t.quantity}: ${entry.quantity}` : null, 'item' in entry ? null : t.anyOfGroups].filter((part) => part !== null).join(', ') || undefined,
              }))}
              dictionary={dictionary}
              onRemove={(line) => removeLine(index, line)}
              editor={(line) => {
                const entry = option.items[line];
                return (
                  <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_7rem] sm:items-start">
                {'item' in entry ? (
                  <Combo
                    label={t.item}
                    options={choices.items}
                    value={entry.item ? [entry.item] : []}
                    onChange={(values) => setLine(index, line, { ...entry, item: values[0] ?? '' })}
                    max={1}
                    choices={choices}
                    dictionary={dictionary}
                  />
                ) : (
                  <div className="space-y-2">
                    <Combo
                      label={t.groups}
                      options={groupOptions(dictionary)}
                      value={entry.groups}
                      onChange={(groups) => setLine(index, line, { ...entry, groups: asGroups(groups) })}
                      max={ITEM_GROUPS.length}
                      choices={choices}
                      dictionary={dictionary}
                    />
                    {tools.choices.length > 0 && (
                      <Checkbox
                        checked={entry.matchesToolChoice === true}
                        onChange={(on) => setLine(index, line, { groups: entry.groups, quantity: entry.quantity, ...(on ? { matchesToolChoice: true } : {}) })}
                        label={t.matchesToolChoice}
                      />
                    )}
                  </div>
                )}
                <NumberField label={t.quantity} value={entry.quantity} min={1} max={100} onChange={(quantity) => quantity !== null && setLine(index, line, { ...entry, quantity })} />
                  </div>
                );
              }}
            />
            {option.items.length < MAX_EQUIPMENT_LINES && (
              <div className="flex flex-wrap gap-2">
                <Button variant="ghost" size="sm" icon="plus" onClick={() => addLine(index, { item: '', quantity: 1 })}>
                  {t.addItem}
                </Button>
                <Button variant="ghost" size="sm" icon="plus" onClick={() => addLine(index, { groups: [], quantity: 1 })}>
                  {t.addGroup}
                </Button>
              </div>
            )}
            <NumberField
              label={t.coins}
              value={option.coins / 100}
              min={0}
              max={100000}
              step={0.01}
              onChange={(gold) => gold !== null && setOption(index, { coins: Math.round(gold * 100) })}
            />
          </div>
        );
      })}
      {equipment.length < MAX_EQUIPMENT_OPTIONS && (
        <Button variant="ghost" icon="plus" onClick={() => onChange([...equipment, { key: optionKey(equipment.length), items: [], coins: 0 }])}>
          {t.addOption}
        </Button>
      )}
    </FieldPart>
  );
}

export const gearProblemText = (problem: GearProblem, dictionary: TranslationDictionary): string => dictionary.contentWizard.gear.problems[problem];
