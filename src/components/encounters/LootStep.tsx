/**
 * Step "Loot & XP" of the encounter wizard (encounter overhaul, phase E2):
 * one card per opponent group with the loot each of its creatures carries
 * (the stat block's gear until the DM changes it) and its XP, the extra
 * loot of the encounter with coins, the loot mode and the difficulty hint.
 * Players never see any of this before the distribution.
 */
import { useMemo, useState, type ReactNode } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Icon, { type IconName } from '../base/Icon';
import NumberField from '../base/NumberField';
import NumberStepper from '../base/NumberStepper';
import SearchField from '../base/SearchField';
import SegmentedControl from '../base/SegmentedControl';
import SelectField from '../base/SelectField';
import Tag from '../base/Tag';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/encounters';
import '../../i18n/parts/items';
import { STANDARD_COINS } from '../../lib/campaign/currency';
import { difficultyOf, partyBudget } from '../../lib/encounters/difficulty';
import { generateLoot } from '../../lib/encounters/lootGenerator';
import { factsKey, opponentGroups, opponentsXp, type OpponentFacts } from '../../lib/encounters/reward';
import { cleanLines, LOOT_LINES_MAX, LOOT_MODES, LOOT_QUANTITY_MAX, XP_MAX, type EncounterLoot, type LootLine, type LootMode, type PreparedParticipant } from '../../lib/encounters/prepared';
import { formatMessage } from '../../lib/ui/format';
import { reloadPage } from '../../lib/ui/unsavedText';
import type { LootContext } from './useLootContext';
import { SOURCE_ICONS } from './sourceIcons';
import '../../styles/play.css';
import '../../styles/fight.css';

const MATCHES = 8;

interface LinesEditorProps {
  dictionary: TranslationDictionary;
  context: LootContext;
  lines: readonly LootLine[];
  onChange: (lines: LootLine[]) => void;
  /** What an empty stage means: a random stage (gear of the defeated) or the default stage */
  emptyStage: 'random' | 'default';
  label: string;
}

function LinesEditor({ dictionary, context, lines, onChange, emptyStage, label }: LinesEditorProps) {
  const l = dictionary.encounters.loot;
  const [query, setQuery] = useState('');
  const matches = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return needle ? context.items.filter((item) => item.label.toLocaleLowerCase().includes(needle)).slice(0, MATCHES) : [];
  }, [context.items, query]);
  const stageOptions = [{ value: '', label: emptyStage === 'random' ? l.stageRandom : l.stageDefault }, ...context.stages.map((stage) => ({ value: stage.id, label: context.stageLabel(stage.id) }))];
  const update = (index: number, change: Partial<LootLine>) =>
    onChange(
      lines.map((line, at) => {
        if (at !== index) return line;
        const next = { ...line, ...change };
        if (!next.condition) delete next.condition;
        return next;
      }),
    );
  const add = (ref: string) => {
    onChange(cleanLines([...lines, { ref, quantity: 1 }]));
    setQuery('');
  };

  return (
    <div className="space-y-2">
      {lines.length === 0 ? (
        <p className="text-xs text-fg-muted">{l.noItems}</p>
      ) : (
        <ul className="space-y-2">
          {lines.map((line, index) => {
            const name = context.byRef.get(line.ref)?.label ?? l.unknownItem;
            return (
              <li key={`${line.ref}|${line.condition ?? ''}`} className="flex flex-wrap items-center gap-3 rounded-md bg-surface-sunken px-3 py-2">
                <span className="min-w-0 flex-1 text-sm text-fg">{name}</span>
                <NumberStepper
                  value={line.quantity}
                  min={1}
                  max={LOOT_QUANTITY_MAX}
                  onChange={(quantity) => update(index, { quantity })}
                  label={formatMessage(l.quantityOf, { name })}
                  decreaseLabel={dictionary.encounters.countLess}
                  increaseLabel={dictionary.encounters.countMore}
                />
                {context.stages.length > 0 && (
                  <SelectField<string> label={l.stage} hideLabel value={line.condition ?? ''} options={stageOptions} onChange={(condition) => update(index, { condition: condition || undefined })} className="w-36" />
                )}
                <Button size="sm" variant="ghost" icon="trash" onClick={() => onChange(lines.filter((_, at) => at !== index))} aria-label={formatMessage(dictionary.encounters.wizard.removeNamed, { name })} />
              </li>
            );
          })}
        </ul>
      )}
      {lines.length < LOOT_LINES_MAX && (
        <div className="space-y-1">
          <SearchField label={label} hideLabel value={query} onChange={setQuery} placeholder={l.addItem} clearLabel={dictionary.ui.clearSearch} />
          {matches.length > 0 && (
            <ul className="space-y-1">
              {matches.map((item) => (
                <li key={item.ref}>
                  <button type="button" className="flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-left text-sm text-fg hover:bg-surface-hover" onClick={() => add(item.ref)}>
                    <Icon name="plus" className="text-fg-muted" />
                    {item.label}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** The items did not load: asks for them again, or offers to load the page again when a file of it is missing */
export function LootItemsFailed({ dictionary, reason, retry }: { dictionary: TranslationDictionary; reason: 'items' | 'code'; retry: () => void }) {
  const l = dictionary.encounters.loot;
  const code = reason === 'code';
  return (
    <div className="space-y-3">
      <Alert tone="danger">{code ? l.itemsFailedReload : l.itemsFailed}</Alert>
      <Button variant="secondary" size="sm" icon="rotate-ccw" onClick={code ? reloadPage : retry}>
        {code ? dictionary.ui.reload : dictionary.srdEntry.retry}
      </Button>
    </div>
  );
}

export interface LootStepProps {
  dictionary: TranslationDictionary;
  context: LootContext | null;
  /** What could not be loaded, shown instead of the step */
  missing: ReactNode;
  facts: ReadonlyMap<string, OpponentFacts> | null;
  participants: PreparedParticipant[];
  loot: EncounterLoot;
  lootMode: LootMode;
  xp: number | null;
  xpUsed: boolean;
  /** Levels of the characters on our side */
  levels: readonly number[];
  nameOf: (participant: Pick<PreparedParticipant, 'source' | 'ref' | 'label'>) => string;
  onChange: (patch: { participants?: PreparedParticipant[]; loot?: EncounterLoot; lootMode?: LootMode; xp?: number | null }) => void;
}

export default function LootStep(props: LootStepProps) {
  const { dictionary, context, facts, participants, loot, nameOf } = props;
  const t = dictionary.encounters;
  const l = t.loot;
  if (props.missing) return props.missing;
  if (!context || !facts) return <Icon name="loader" className="animate-spin text-accent" />;

  const groups = opponentGroups(participants);
  const setGroup = (key: string, change: Partial<PreparedParticipant>) =>
    props.onChange({
      participants: participants.map((item) => {
        if (item.key !== key) return item;
        const next = { ...item, ...change };
        if (change.xp === undefined && 'xp' in change) delete next.xp;
        if (change.loot === undefined && 'loot' in change) delete next.loot;
        return next;
      }),
    });

  const sumXp = opponentsXp(participants, facts);
  const totalXp = props.xp ?? sumXp;
  const budget = partyBudget(props.levels);
  const difficulty = difficultyOf(totalXp, budget);

  const suggest = () => {
    const opponents = groups.flatMap((item) => {
      const key = factsKey(item);
      const found = key ? facts.get(key) : undefined;
      return found ? Array.from({ length: item.count }, () => ({ ...found, xp: item.xp ?? found.xp })) : [];
    });
    const generated = generateLoot(opponents, context.items, () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32);
    const coins = Object.fromEntries(Object.entries(generated.coins).filter(([, amount]) => (amount ?? 0) > 0)) as Record<string, number>;
    props.onChange({ loot: { ...(generated.items.length > 0 ? { items: generated.items } : {}), ...(Object.keys(coins).length > 0 ? { coins } : {}) } });
  };

  const setCoin = (coin: string, amount: number | null) => {
    const coins = { ...(loot.coins ?? {}) };
    if (amount && amount > 0) coins[coin] = amount;
    else delete coins[coin];
    props.onChange({ loot: { ...loot, coins } });
  };

  return (
    <div className="space-y-6">
      <section className="space-y-3" aria-labelledby="loot-mode">
        <h2 id="loot-mode" className="font-serif font-bold text-heading">
          {l.mode}
        </h2>
        <LootModeChooser dictionary={props.dictionary} value={props.lootMode} onChange={(lootMode) => props.onChange({ lootMode })} />
        <p className="flex items-start gap-2 text-xs text-fg-muted">
          <Icon name="lock" className="mt-0.5 shrink-0" />
          {l.confirmHint}
        </p>
      </section>

      <section className="space-y-3" aria-labelledby="loot-groups">
        <h2 id="loot-groups" className="font-serif font-bold text-heading">
          {l.carried}
        </h2>
        {groups.length === 0 && <p className="text-xs text-fg-muted">{l.noOpponents}</p>}
        {groups.map((item) => {
          const key = factsKey(item);
          const found = key ? facts.get(key) : undefined;
          const lines = item.loot ?? found?.gear ?? [];
          const name = nameOf(item);
          return (
            <div key={item.key} className="realm-camp space-y-3 p-3" data-camp="foe">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2">
                  <Icon name={SOURCE_ICONS[item.source]} className="shrink-0 text-fg-muted" />
                  <h3 className="truncate font-semibold text-heading">{item.count > 1 ? `${item.count} × ${name}` : name}</h3>
                </div>
                {props.xpUsed && (
                  <NumberField
                    label={l.xpEach}
                    value={item.xp ?? found?.xp ?? null}
                    onChange={(xp) => setGroup(item.key, { xp: xp === null || xp === found?.xp ? undefined : Math.min(XP_MAX, xp) })}
                    min={0}
                    max={XP_MAX}
                    optional
                    className="w-32"
                  />
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-2xs text-fg-muted">{item.count > 1 ? l.eachCarries : l.carries}</p>
                {item.loot ? (
                  found && (
                    <button type="button" className="realm-details-link" onClick={() => setGroup(item.key, { loot: undefined })}>
                      {l.backToGear}
                    </button>
                  )
                ) : (
                  found && found.gear.length > 0 && <span className="text-2xs text-fg-muted">{l.fromStatBlock}</span>
                )}
              </div>
              <LinesEditor dictionary={dictionary} context={context} lines={lines} emptyStage="random" label={formatMessage(l.addItemTo, { name })} onChange={(next) => setGroup(item.key, { loot: next })} />
              {item.source === 'npc' && <p className="text-2xs text-fg-muted">{formatMessage(l.fromInventory, { name })}</p>}
            </div>
          );
        })}
      </section>

      <section className="space-y-3" aria-labelledby="loot-extra">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="loot-extra" className="font-serif font-bold text-heading">
            {l.extra}
          </h2>
          {props.lootMode === 'semi' && (
            <Button size="sm" variant="secondary" icon="dices" onClick={suggest}>
              {loot.items || loot.coins ? l.reroll : l.suggest}
            </Button>
          )}
        </div>
        {props.lootMode === 'semi' && <p className="text-xs text-fg-muted">{l.suggestHint}</p>}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {STANDARD_COINS.map((coin) => (
            <NumberField key={coin} label={dictionary.currencies.coins[coin].abbr} value={loot.coins?.[coin] ?? null} onChange={(amount) => setCoin(coin, amount)} min={0} max={10_000_000} optional />
          ))}
        </div>
        <LinesEditor dictionary={dictionary} context={context} lines={loot.items ?? []} emptyStage="default" label={l.addExtra} onChange={(items) => props.onChange({ loot: { ...loot, items } })} />
      </section>

      <section className="space-y-3" aria-labelledby="loot-xp">
        <h2 id="loot-xp" className="font-serif font-bold text-heading">
          {props.xpUsed ? l.xpAndDifficulty : l.difficulty}
        </h2>
        {props.xpUsed && (
          <div className="flex flex-wrap items-end gap-4">
            <NumberField label={l.xpTotal} value={props.xp} onChange={(xp) => props.onChange({ xp: xp === null ? null : Math.min(XP_MAX, xp) })} min={0} max={XP_MAX} optional hint={formatMessage(l.xpTotalHint, { xp: sumXp })} className="w-48" />
          </div>
        )}
        {difficulty ? (
          <Alert tone={difficulty === 'deadly' ? 'danger' : difficulty === 'high' ? 'warning' : 'info'}>
            {formatMessage(l.difficultyLine, { difficulty: l.difficulties[difficulty], xp: totalXp, low: budget.low, moderate: budget.moderate, high: budget.high, count: props.levels.length })}
            {(difficulty === 'trivial' || difficulty === 'deadly') && <span className="block text-xs">{l.difficultyOwnBand}</span>}
          </Alert>
        ) : (
          <p className="text-xs text-fg-muted">{l.noCharacters}</p>
        )}
      </section>
    </div>
  );
}

const MODE_ICONS: Record<LootMode, IconName> = { auto: 'sparkles', semi: 'wand', manual: 'pencil' };

/** Suggestions need the loot step, which quick encounters skip */
const QUICK_LOOT_MODES = ['auto', 'manual'] as const;

/**
 * The loot mode of one encounter (P8.3, plan 20261219_plan_ui_feedback_round.md):
 * chosen while it is created, with the explanation of the chosen mode below.
 * The generator modes are a house rule ([LEGAL-3]). Quick encounters have
 * no loot step, so they leave out the suggestions and the extra loot (`quick`).
 */
export function LootModeChooser({ dictionary, value, onChange, quick = false }: { dictionary: TranslationDictionary; value: LootMode; onChange: (mode: LootMode) => void; quick?: boolean }) {
  const l = dictionary.encounters.loot;
  const modes = quick ? QUICK_LOOT_MODES : LOOT_MODES;
  return (
    <div className="space-y-3">
      <SegmentedControl options={modes.map((mode) => ({ value: mode, label: l.modes[mode] }))} value={value} onChange={onChange} label={l.mode} />
      <div className="realm-tile flex items-start gap-3 p-3" aria-live="polite">
        <Icon name={MODE_ICONS[value]} className="mt-0.5 shrink-0 text-accent" />
        <div className="min-w-0 space-y-1">
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-fg">
            {l.modes[value]}
            {value !== 'manual' && <Tag variant="gold">{dictionary.ui.houseRule}</Tag>}
          </p>
          <p className="text-sm text-fg-secondary">{quick && value === 'manual' ? l.quickManualHint : l.modeHints[value]}</p>
        </div>
      </div>
    </div>
  );
}
