/**
 * Mechanics of one feature in the content wizard (plan
 * 20261215_plan_homebrew_mechanics_and_reserve.md, B, phase M3): limited
 * uses, actions for the sheet and the fight (ActionFields), Advantage or Disadvantage, saving throw proficiencies, senses,
 * resistances, hit points, temporary hit points and drawbacks, each with an
 * optional level range; gifts of coins, items and XP (phase M6) where the
 * campaign's coins and items are known (`gifts`). Grants of other types
 * (from a template) are kept unchanged and only counted.
 */
import { useState } from 'react';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import Icon, { type IconName } from '../../base/Icon';
import NumberField from '../../base/NumberField';
import NumberStepper from '../../base/NumberStepper';
import SelectField from '../../base/SelectField';
import TextField from '../../base/TextField';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/content';
import '../../../i18n/parts/vocabulary';
import { blankGrant, grantPreview, isEditableGrant, usesKey, withText, type EditableGrant, type EditableGrantType, type PreviewAmount } from '../../../lib/campaignContent/grantDrafts';
import { localize } from '../../../lib/srd/content';
import {
  ABILITIES,
  ABILITY_BONUS_MAX,
  CONDITIONS,
  COUNTER_RECHARGES,
  DAMAGE_TYPES,
  GIFT_LIMITS,
  REROLL_KEEPS,
  REROLL_ROLLS,
  REROLL_WHOSE,
  ROLL_MODE_KINDS,
  ROLL_TARGETS,
  SENSES,
  SKILLS,
  TEMP_HP_RESTS,
  type Ability,
  type DamageType,
  type Grant,
  type LevelScope,
} from '../../../lib/srd/schema';
import { compareLabels } from '../../../lib/ui/collate';
import { formatMessage } from '../../../lib/ui/format';
import ActionFields from './ActionFields';
import AmountField, { type CounterChoice } from './AmountField';
import CheckboxGroup from './CheckboxGroup';
import { BoxRow, EditRows, FieldPart, RowSurface, type EditRow } from './FormParts';
import { Combo, type GearChoices } from './GearFields';

/** What a gift can hold: the campaign's coins (`<currencyId>:<coinId>`) and items */
export interface GiftChoices extends GearChoices {
  coins: readonly { key: string; label: string }[];
}

type Labels = TranslationDictionary['contentWizard']['grants'];

interface GrantEditorProps {
  grants: readonly Grant[];
  onChange: (grants: Grant[]) => void;
  /** Language of the form's texts */
  lang: string;
  dictionary: TranslationDictionary;
  /** Offers gifts; without it (no campaign) they are kept but not offered */
  gifts?: GiftChoices;
  /** Class counters an action may spend (class and subclass features) */
  counters?: readonly CounterChoice[];
}

/**
 * What the list gives at a chosen character level: amounts that grow with
 * the level or the Proficiency Bonus, level ranges and gifts (M3 open point)
 */
function LevelPreview({ grants, lang, dictionary }: { grants: readonly Grant[]; lang: string; dictionary: TranslationDictionary }) {
  const t = dictionary.contentWizard.grants;
  const p = t.preview;
  const [level, setLevel] = useState(1);
  const entries = grantPreview(grants, level);
  if (entries.length === 0) return null;
  const nameOf = (grant: Grant) => ('name' in grant && grant.name && typeof grant.name === 'object' ? localize(grant.name, lang, ['en']) : '') || (isEditableGrant(grant) ? t.types[grant.type] : grant.type);
  const amountText = (amount: PreviewAmount) =>
    amount.ability
      ? formatMessage(amount.value === 0 ? p.ability : p.abilityPlus, { value: amount.value, ability: dictionary.rules.abilities[amount.ability], minimum: amount.minimum ?? 1 })
      : String(amount.value);
  const detail = (entry: (typeof entries)[number]) => {
    const { grant, amount } = entry;
    if (grant.type === 'gift') return entry.giftNow ? p.giftNow : p.giftNot;
    if (!amount) return p.applies;
    const text = amountText(amount);
    return formatMessage(grant.type === 'uses' ? p.uses : grant.type === 'hit-points' ? p.hitPoints : p.tempHitPoints, { amount: text });
  };
  const active = entries.filter((entry) => entry.active);
  const inactive = entries.filter((entry) => !entry.active);
  const list = new Intl.ListFormat(lang, { type: 'conjunction' });
  return (
    <section className="space-y-2" aria-label={p.heading}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-serif text-lg font-medium text-heading">{p.heading}</p>
        <span className="flex items-center gap-3">
          <span className="text-xs text-fg-muted" aria-hidden="true">
            {p.level}
          </span>
          <NumberStepper label={p.level} value={level} min={1} max={20} onChange={setLevel} decreaseLabel={p.lower} increaseLabel={p.higher} />
        </span>
      </div>
      {active.length === 0 ? (
        <p className="text-xs text-fg-muted">{p.empty}</p>
      ) : (
        <dl className="realm-surface realm-list-rule px-4" aria-live="polite">
          {active.map((entry) => (
            <div key={entry.index} className="flex flex-wrap items-center justify-between gap-x-4 py-2 text-sm">
              <dt className="min-w-0 break-words text-fg-secondary">{nameOf(entry.grant)}</dt>
              <dd className="text-fg">{detail(entry)}</dd>
            </div>
          ))}
        </dl>
      )}
      {inactive.length > 0 && <p className="text-2xs text-fg-muted">{formatMessage(p.inactive, { list: list.format(inactive.map((entry) => nameOf(entry.grant))) })}</p>}
    </section>
  );
}

/** The kinds of mechanics as the chooser groups them; every editable kind stands in one group */
export const GRANT_GROUPS: readonly (readonly [keyof Labels['groups'], readonly EditableGrantType[]])[] = [
  ['abilities', ['uses', 'action', 'reroll', 'spell-slots']],
  ['rolls', ['roll-mode', 'save-proficiency', 'extra-damage', 'save-dc']],
  ['body', ['hit-points', 'temp-hit-points', 'sense', 'resistance', 'ability-bonus']],
  ['other', ['drawback', 'gift']],
];

const GRANT_ICONS: Record<EditableGrantType, IconName> = {
  uses: 'reserve',
  action: 'zap',
  reroll: 'dices',
  'spell-slots': 'wand',
  'roll-mode': 'swap',
  'save-proficiency': 'shield-check',
  'extra-damage': 'swords',
  'save-dc': 'shield',
  'hit-points': 'heart',
  'temp-hit-points': 'heart-pulse',
  sense: 'eye',
  resistance: 'shield-alert',
  'ability-bonus': 'level-up',
  drawback: 'skull',
  gift: 'gift',
};

/** A mechanic in the list: its own name over its kind, or the kind alone, and the levels it counts on */
function grantRow(grant: Grant, lang: string, t: Labels): EditRow {
  const kind = isEditableGrant(grant) ? t.types[grant.type] : grant.type;
  const { from, to } = ('at' in grant && grant.at) || {};
  const levels =
    from !== undefined && to !== undefined ? formatMessage(t.betweenLevels, { from, to }) : from !== undefined ? formatMessage(t.fromLevel, { from }) : to !== undefined ? formatMessage(t.toLevel, { to }) : null;
  const named = 'name' in grant && typeof grant.name === 'object';
  const parts = [named ? kind : null, levels].filter((part) => part !== null);
  return { name: named ? (grant.name?.[lang] ?? '') : kind, detail: parts.length > 0 ? parts.join(', ') : undefined };
}

/** "From level" and "To level"; both empty: every level */
function ScopeFields({ at, onChange, labels }: { at: LevelScope | undefined; onChange: (at: LevelScope | undefined) => void; labels: Labels }) {
  const set = (patch: LevelScope) => {
    const next = { ...(at ?? {}), ...patch };
    const clean: LevelScope = { ...(next.from !== undefined ? { from: next.from } : {}), ...(next.to !== undefined ? { to: next.to } : {}) };
    onChange(Object.keys(clean).length > 0 ? clean : undefined);
  };
  return (
    <div className="grid grid-cols-2 gap-3">
      <NumberField label={labels.from} value={at?.from ?? null} min={1} max={20} optional hint={labels.scopeHint} onChange={(from) => set({ from: from ?? undefined })} />
      <NumberField label={labels.to} value={at?.to ?? null} min={1} max={20} optional onChange={(to) => set({ to: to ?? undefined })} />
    </div>
  );
}

type GiftGrant = Extract<Grant, { type: 'gift' }>;

/** Name, coins, items and XP of a gift, and whether it comes at every level */
function GiftFields({ grant, onChange, lang, dictionary, choices }: { grant: GiftGrant; onChange: (grant: GiftGrant) => void; lang: string; dictionary: TranslationDictionary; choices: GiftChoices }) {
  const t = dictionary.contentWizard.grants;
  const items = grant.items ?? [];
  const setCoin = (key: string, count: number | null) => {
    const { [key]: _old, ...rest } = grant.coins ?? {};
    const coins = count ? { ...rest, [key]: count } : rest;
    const { coins: _coins, ...without } = grant;
    onChange(Object.keys(coins).length > 0 ? { ...without, coins } : without);
  };
  const setItems = (next: { ref: string; quantity: number }[]) => {
    const { items: _items, ...without } = grant;
    onChange(next.length > 0 ? { ...without, items: next } : without);
  };
  return (
    <div className="space-y-4">
      <p className="text-2xs text-fg-muted">{t.giftHint}</p>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_12rem]">
        <TextField label={t.giftName} value={grant.name[lang] ?? ''} maxLength={120} onChange={(name) => onChange({ ...grant, name: withText(grant.name, lang, name) })} />
        <NumberField
          label={t.giftXp}
          value={grant.xp ?? null}
          min={1}
          max={GIFT_LIMITS.xp}
          optional
          onChange={(xp) => {
            const { xp: _xp, ...without } = grant;
            onChange(xp ? { ...without, xp } : without);
          }}
        />
      </div>
      {choices.coins.length > 0 && (
        <fieldset className="space-y-2">
          <legend className="realm-field-label mb-1.5">{t.giftCoins}</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            {choices.coins.map((coin) => (
              <NumberField key={coin.key} label={coin.label} value={grant.coins?.[coin.key] ?? null} min={1} max={GIFT_LIMITS.coins} optional onChange={(count) => setCoin(coin.key, count)} />
            ))}
          </div>
        </fieldset>
      )}
      <fieldset className="space-y-2">
        <legend className="realm-field-label mb-1.5">{t.giftItems}</legend>
        {items.map((item, index) => (
          <div key={index} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_7rem] sm:items-start">
            <Combo
              label={t.giftItem}
              options={choices.items}
              value={item.ref ? [item.ref] : []}
              onChange={(values) => setItems(items.map((line, at) => (at === index ? { ...line, ref: values[0] ?? '' } : line)))}
              max={1}
              choices={choices}
              dictionary={dictionary}
            />
            <div className="space-y-1">
              <NumberField
                label={t.giftQuantity}
                value={item.quantity}
                min={1}
                max={GIFT_LIMITS.quantity}
                onChange={(quantity) => quantity !== null && setItems(items.map((line, at) => (at === index ? { ...line, quantity } : line)))}
              />
              <Button type="button" variant="ghost" size="sm" onClick={() => setItems(items.filter((_, at) => at !== index))}>
                {t.giftRemoveItem}
              </Button>
            </div>
          </div>
        ))}
        {items.length < GIFT_LIMITS.lines && (
          <Button type="button" variant="ghost" icon="plus" onClick={() => setItems([...items, { ref: '', quantity: 1 }])}>
            {t.giftAddItem}
          </Button>
        )}
      </fieldset>
      <RowSurface>
        <BoxRow checked={grant.each === true} label={t.giftEach} onChange={(each) => onChange({ ...grant, each })} />
      </RowSurface>
    </div>
  );
}

function GrantFields({
  grant,
  all,
  onChange,
  lang,
  dictionary,
  gifts,
  counters,
}: {
  grant: EditableGrant;
  all: readonly Grant[];
  onChange: (grant: EditableGrant) => void;
  lang: string;
  dictionary: TranslationDictionary;
  gifts?: GiftChoices;
  counters?: readonly CounterChoice[];
}) {
  const t = dictionary.contentWizard.grants;
  const abilities = ABILITIES.map((value) => ({ value, label: dictionary.rules.abilities[value] }));
  switch (grant.type) {
    case 'uses':
      return (
        <div className="space-y-3">
          <TextField
            label={t.usesName}
            value={grant.name[lang] ?? ''}
            maxLength={120}
            onChange={(name) => {
              // A new counter takes its key from the name; stored keys stay so spent uses keep counting
              const fresh = !grant.name[lang]?.trim() || grant.key === usesKey(all, grant.name[lang] ?? '', grant.key);
              onChange({ ...grant, name: withText(grant.name, lang, name), key: fresh ? usesKey(all, name, grant.key) : grant.key });
            }}
          />
          <AmountField amount={grant.amount} onChange={(amount) => onChange({ ...grant, amount })} labels={t} dictionary={dictionary} />
          <SelectField label={t.recharge} value={grant.recharge} options={COUNTER_RECHARGES.map((value) => ({ value, label: t.recharges[value] }))} onChange={(recharge) => onChange({ ...grant, recharge })} />
        </div>
      );
    case 'action':
      return <ActionFields grant={grant} all={all} onChange={onChange} lang={lang} dictionary={dictionary} counters={counters} />;
    case 'roll-mode': {
      const saveBy = grant.against ? 'conditions' : 'abilities';
      return (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField label={t.mode} value={grant.mode} options={ROLL_MODE_KINDS.map((value) => ({ value, label: t.modes[value] }))} onChange={(mode) => onChange({ ...grant, mode })} />
            <SelectField
              label={t.on}
              value={grant.on}
              options={ROLL_TARGETS.map((value) => ({ value, label: t.targets[value] }))}
              onChange={(on) => onChange({ type: grant.type, mode: grant.mode, on, ...(on === 'skill' ? { skills: [] } : on === 'save' ? { abilities: [] } : {}), ...(grant.at ? { at: grant.at } : {}) })}
            />
          </div>
          {grant.on === 'skill' && (
            <CheckboxGroup
              legend={t.skills}
              values={grant.skills ?? []}
              options={SKILLS.map((value) => ({ value, label: dictionary.rules.skills[value] })).sort((a, b) => compareLabels(a.label, b.label))}
              onChange={(skills) => onChange({ ...grant, skills })}
            />
          )}
          {grant.on === 'save' && (
            <>
              <SelectField
                label={t.saveBy}
                value={saveBy}
                options={[
                  { value: 'abilities', label: t.saveAbilities },
                  { value: 'conditions', label: t.saveConditions },
                ]}
                onChange={(by) => onChange({ type: grant.type, mode: grant.mode, on: grant.on, ...(by === 'conditions' ? { against: [] } : { abilities: [] }), ...(grant.at ? { at: grant.at } : {}) })}
                hint={saveBy === 'conditions' ? t.saveConditionsHint : undefined}
              />
              {saveBy === 'abilities' ? (
                <CheckboxGroup legend={t.abilities} values={grant.abilities ?? []} options={abilities} onChange={(list) => onChange({ ...grant, abilities: list })} />
              ) : (
                <CheckboxGroup
                  legend={t.conditions}
                  values={grant.against ?? []}
                  options={CONDITIONS.map((value) => ({ value, label: dictionary.vocabulary.conditions[value] }))}
                  onChange={(against) => onChange({ ...grant, against })}
                />
              )}
            </>
          )}
        </div>
      );
    }
    case 'save-proficiency':
      return <CheckboxGroup legend={t.abilities} values={grant.abilities} options={abilities} onChange={(list) => onChange({ ...grant, abilities: list })} />;
    case 'sense':
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField label={t.sense} value={grant.sense} options={SENSES.map((value) => ({ value, label: t.senses[value] }))} onChange={(sense) => onChange({ ...grant, sense })} />
          <NumberField label={t.range} value={grant.range} min={5} max={300} step={5} onChange={(range) => range !== null && onChange({ ...grant, range })} />
        </div>
      );
    case 'resistance':
      return (
        <CheckboxGroup
          legend={t.damageTypes}
          values={grant.damageTypes}
          options={DAMAGE_TYPES.map((value) => ({ value, label: dictionary.vocabulary.damageTypes[value] }))}
          onChange={(damageTypes) => onChange({ ...grant, damageTypes })}
        />
      );
    case 'hit-points':
      return (
        <AmountField
          amount={grant.amount ?? { perLevel: grant.perLevel ?? 1 }}
          onChange={(amount) => onChange({ type: grant.type, amount, ...(grant.at ? { at: grant.at } : {}) })}
          labels={t}
          dictionary={dictionary}
        />
      );
    case 'temp-hit-points': {
      const uses = all.flatMap((entry) => (entry.type === 'uses' ? [entry] : []));
      const when = grant.use !== undefined ? 'use' : (grant.rest ?? 'long');
      return (
        <div className="space-y-3">
          <AmountField amount={grant.amount} onChange={(amount) => onChange({ ...grant, amount })} labels={t} dictionary={dictionary} />
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField
              label={t.when}
              value={when}
              options={[...TEMP_HP_RESTS.map((value) => ({ value, label: t.whens[value] })), ...(uses.length > 0 ? [{ value: 'use' as const, label: t.whens.use }] : [])]}
              onChange={(next) =>
                onChange({ type: grant.type, amount: grant.amount, ...(next === 'use' ? { use: uses[0]?.key ?? '' } : { rest: next }), ...(grant.at ? { at: grant.at } : {}) })
              }
            />
            {grant.use !== undefined && (
              <SelectField
                label={t.useOf}
                value={grant.use}
                options={uses.map((entry) => ({ value: entry.key, label: entry.name[lang] || entry.key }))}
                onChange={(use) => onChange({ ...grant, use })}
              />
            )}
          </div>
        </div>
      );
    }
    case 'extra-damage':
      return (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_8rem_minmax(0,1fr)]">
            <TextField label={t.damageName} value={grant.name[lang] ?? ''} maxLength={120} onChange={(name) => onChange({ ...grant, name: withText(grant.name, lang, name) })} />
            <TextField label={t.dice} hint={t.diceHint} value={grant.dice} maxLength={6} onChange={(dice) => onChange({ ...grant, dice: dice.trim().toLowerCase() })} />
            <SelectField<DamageType>
              label={t.damageType}
              value={grant.damageType}
              options={DAMAGE_TYPES.map((value) => ({ value, label: dictionary.vocabulary.damageTypes[value] }))}
              onChange={(damageType) => onChange({ ...grant, damageType })}
            />
          </div>
          <TextField
            label={t.damageWhen}
            hint={t.damageWhenHint}
            value={grant.when?.[lang] ?? ''}
            maxLength={500}
            onChange={(when) => {
              const { when: _old, ...rest } = grant;
              onChange(when.trim() ? { ...rest, when: withText(grant.when, lang, when) } : rest);
            }}
          />
          <RowSurface>
            <BoxRow checked={grant.oncePerTurn === true} label={t.oncePerTurn} onChange={(once) => onChange({ ...grant, oncePerTurn: once })} />
          </RowSurface>
        </div>
      );
    case 'spell-slots':
      return (
        <div className="grid gap-4 sm:grid-cols-2">
          <NumberField label={t.slotLevel} value={grant.level} min={1} max={9} onChange={(level) => level !== null && onChange({ ...grant, level })} />
          <NumberField label={t.slotCount} hint={t.slotHint} value={grant.count} min={1} max={4} onChange={(count) => count !== null && onChange({ ...grant, count })} />
        </div>
      );
    case 'save-dc':
      return (
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label={t.saveDcName} hint={t.saveDcHint} value={grant.name[lang] ?? ''} maxLength={120} onChange={(name) => onChange({ ...grant, name: withText(grant.name, lang, name) })} />
          <SelectField<Ability>
            label={t.saveDcAbility}
            value={grant.ability}
            options={ABILITIES.map((value) => ({ value, label: dictionary.rules.abilities[value] }))}
            onChange={(ability) => onChange({ ...grant, ability })}
          />
        </div>
      );
    case 'reroll': {
      const uses = all.flatMap((entry) => (entry.type === 'uses' ? [entry] : []));
      return (
        <div className="space-y-4">
          <p className="text-2xs text-fg-muted">{t.rerollHint}</p>
          <TextField label={t.rerollName} value={grant.name[lang] ?? ''} maxLength={120} onChange={(name) => onChange({ ...grant, name: withText(grant.name, lang, name) })} />
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField
              label={t.rerollWhose}
              value={grant.whose}
              options={REROLL_WHOSE.map((value) => ({ value, label: t.rerollWhoses[value] }))}
              // Rolls against the character are attacks only
              onChange={(whose) => onChange({ ...grant, whose, ...(whose === 'against' ? { rolls: ['attack' as const] } : {}) })}
            />
            <SelectField label={t.rerollKeep} value={grant.keep} options={REROLL_KEEPS.map((value) => ({ value, label: t.rerollKeeps[value] }))} onChange={(keep) => onChange({ ...grant, keep })} />
          </div>
          {grant.whose === 'own' && (
            <CheckboxGroup
              legend={t.rerollRolls}
              values={grant.rolls}
              options={REROLL_ROLLS.map((value) => ({ value, label: t.rerollRollKinds[value] }))}
              onChange={(rolls) => onChange({ ...grant, rolls })}
            />
          )}
          {uses.length > 0 && (
            <SelectField
              label={t.rerollUse}
              value={uses.some((entry) => entry.key === grant.use) ? grant.use : ''}
              options={[...(uses.some((entry) => entry.key === grant.use) ? [] : [{ value: '', label: t.rerollUse }]), ...uses.map((entry) => ({ value: entry.key, label: entry.name[lang] || entry.key }))]}
              onChange={(use) => onChange({ ...grant, use })}
            />
          )}
        </div>
      );
    }
    case 'ability-bonus':
      return (
        <div className="space-y-3">
          <p className="text-2xs text-fg-muted">{t.abilityBonusHint}</p>
          <div className="grid gap-3 sm:grid-cols-3">
            {ABILITIES.map((ability) => (
              <NumberField
                key={ability}
                label={dictionary.rules.abilities[ability]}
                value={grant.abilities[ability] ?? null}
                min={1}
                max={ABILITY_BONUS_MAX}
                optional
                onChange={(points) => {
                  const { [ability]: _old, ...rest } = grant.abilities;
                  onChange({ ...grant, abilities: points ? { ...rest, [ability]: points } : rest });
                }}
              />
            ))}
          </div>
        </div>
      );
    case 'gift':
      return gifts ? <GiftFields grant={grant} onChange={onChange} lang={lang} dictionary={dictionary} choices={gifts} /> : null;
    case 'drawback':
      return <TextField label={t.drawbackText} value={grant.text[lang] ?? ''} rows={3} maxLength={2000} onChange={(text) => onChange({ ...grant, text: withText(grant.text, lang, text) })} />;
  }
}

export default function GrantEditor({ grants, onChange, lang, dictionary, gifts, counters }: GrantEditorProps) {
  const t = dictionary.contentWizard.grants;
  const [choosing, setChoosing] = useState(false);
  // Without the campaign's coins and items, gifts stay as they are
  const editable = (grant: Grant): grant is EditableGrant => isEditableGrant(grant) && (grant.type !== 'gift' || gifts !== undefined);
  const kept = grants.filter((grant) => !editable(grant)).length;
  const set = (index: number, next: Grant) => {
    const before = grants[index];
    // A counter whose key follows its new name keeps what spends it
    const renamed = before.type === 'uses' && next.type === 'uses' && before.key !== next.key ? { from: before.key, to: next.key } : null;
    onChange(
      grants.map((grant, at) => {
        if (at === index) return next;
        if (renamed && (grant.type === 'temp-hit-points' || grant.type === 'reroll' || grant.type === 'action') && grant.use === renamed.from) return { ...grant, use: renamed.to };
        return grant;
      }),
    );
  };
  const remove = (index: number) => {
    const removed = grants[index];
    onChange(
      grants
        .filter((_, at) => at !== index)
        .map((grant) => {
          if (removed.type !== 'uses') return grant;
          // Temporary hit points that spent the removed uses go back to a Long Rest
          if (grant.type === 'temp-hit-points' && grant.use === removed.key) return { type: grant.type, amount: grant.amount, rest: 'long' as const, ...(grant.at ? { at: grant.at } : {}) };
          // Actions that spent them have no limit any more
          if (grant.type === 'action' && grant.use === removed.key) {
            const { use: _use, spend: _spend, ...free } = grant;
            return free;
          }
          return grant;
        }),
    );
  };
  // The rows show only what the form can change; each keeps its place in the whole list
  const places = grants.flatMap((grant, index) => (editable(grant) ? [index] : []));
  return (
    <FieldPart title={t.heading} hint={t.hint}>
      {kept > 0 && <p className="text-2xs text-fg-muted">{kept === 1 ? t.keptOne : formatMessage(t.kept, { count: kept })}</p>}
      <EditRows
        label={t.heading}
        rows={places.map((place) => grantRow(grants[place], lang, t))}
        dictionary={dictionary}
        empty={kept > 0 ? undefined : t.empty}
        onAdd={() => setChoosing(true)}
        addLabel={t.add}
        onRemove={(row) => remove(places[row])}
        editor={(row) => {
          const grant = grants[places[row]];
          if (!editable(grant)) return null;
          return (
            <>
              <GrantFields grant={grant} all={grants} onChange={(next) => set(places[row], next)} lang={lang} dictionary={dictionary} gifts={gifts} counters={counters} />
              <ScopeFields at={grant.at} onChange={(at) => set(places[row], { ...grant, at } as EditableGrant)} labels={t} />
            </>
          );
        }}
      />
      <LevelPreview grants={grants} lang={lang} dictionary={dictionary} />
      <Dialog open={choosing} title={t.add} closeLabel={dictionary.ui.close} onClose={() => setChoosing(false)}>
        <div className="space-y-5">
          {GRANT_GROUPS.map(([group, types]) => (
            <section key={group} className="space-y-1.5" aria-label={t.groups[group]}>
              <h3 className="font-serif text-lg font-medium text-heading">{t.groups[group]}</h3>
              <ul className="realm-surface realm-list-rule">
                {types
                  .filter((type) => type !== 'gift' || gifts !== undefined)
                  .map((type) => (
                    <li key={type}>
                      <button
                        type="button"
                        className="flex min-h-13 w-full cursor-pointer items-center gap-3 px-3 py-2 text-left text-sm text-fg"
                        onClick={() => {
                          setChoosing(false);
                          onChange([...grants, blankGrant(type, grants, lang)]);
                        }}
                      >
                        <Icon name={GRANT_ICONS[type]} className="shrink-0 text-fg-muted" />
                        <span className="min-w-0 flex-1">{t.types[type]}</span>
                        <Icon name="chevron-right" className="shrink-0 text-fg-muted" />
                      </button>
                    </li>
                  ))}
              </ul>
            </section>
          ))}
        </div>
      </Dialog>
    </FieldPart>
  );
}
