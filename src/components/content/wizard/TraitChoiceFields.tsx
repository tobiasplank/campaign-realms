/**
 * Options of a homebrew species trait in the content wizard (plan
 * 20261215_plan_homebrew_mechanics_and_reserve.md, D, phase M4): the player
 * picks one option, each with its own text and mechanics; the trait may let
 * the player change the option after a Long Rest.
 */
import TextField from '../../base/TextField';
import Toggle from '../../base/Toggle';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/content';
import { blankSpeciesOption, MIN_TRAIT_OPTIONS, type SpeciesOptionForm, type TraitChoiceForm } from '../../../lib/campaignContent/optionDrafts';
import type { GiftChoices } from './GrantEditor';
import { BoxRow, EditRows, mechanicsLine, RowSurface } from './FormParts';
import GrantEditor from './LateGrantEditor';

/** Most options a trait offers */
const MAX_TRAIT_OPTIONS = 12;

interface TraitChoiceFieldsProps {
  choice: TraitChoiceForm | undefined;
  onChange: (choice: TraitChoiceForm | undefined) => void;
  lang: string;
  dictionary: TranslationDictionary;
  gifts?: GiftChoices;
}

export default function TraitChoiceFields({ choice, onChange, lang, dictionary, gifts }: TraitChoiceFieldsProps) {
  const t = dictionary.contentWizard.traitOptions;
  const options = choice?.options ?? [];
  const setOption = (index: number, patch: Partial<SpeciesOptionForm>) =>
    choice && onChange({ ...choice, options: options.map((option, at) => (at === index ? { ...option, ...patch } : option)) });
  return (
    <div className="space-y-3">
      <RowSurface>
      <Toggle
        checked={choice !== undefined}
        label={t.toggle}
        description={t.toggleHint}
        onChange={(on) => onChange(on ? { options: [blankSpeciesOption(), blankSpeciesOption()], rest: false } : undefined)}
      />
      {choice && <BoxRow checked={choice.rest} label={t.rest} description={t.restHint} onChange={(rest) => onChange({ ...choice, rest })} />}
      </RowSurface>
      {choice && (
        <EditRows
          label={t.toggle}
          rows={options.map((option) => ({ name: option.name, detail: mechanicsLine(option.grants.length, dictionary) ?? (Object.keys(option.kept).length > 0 ? dictionary.contentWizard.rows.fromTemplate : option.text.trim() ? dictionary.contentWizard.rows.onlyText : dictionary.contentWizard.rows.noText) }))}
          dictionary={dictionary}
          onAdd={options.length < MAX_TRAIT_OPTIONS ? () => onChange({ ...choice, options: [...options, blankSpeciesOption()] }) : undefined}
          addLabel={t.add}
          onRemove={options.length > MIN_TRAIT_OPTIONS ? (index) => onChange({ ...choice, options: options.filter((_, at) => at !== index) }) : undefined}
          editor={(index) => {
            const option = options[index];
            return (
              <>
                <TextField label={t.name} value={option.name} maxLength={200} onChange={(name) => setOption(index, { name })} />
                <TextField label={t.text} value={option.text} rows={3} maxLength={5000} onChange={(text) => setOption(index, { text })} />
                {Object.keys(option.kept).length > 0 && <p className="text-2xs text-fg-muted">{t.kept}</p>}
                <GrantEditor grants={option.grants} onChange={(grants) => setOption(index, { grants })} lang={lang} dictionary={dictionary} gifts={gifts} />
              </>
            );
          }}
        />
      )}
    </div>
  );
}
