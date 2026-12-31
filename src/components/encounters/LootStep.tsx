/**
 * Step "Loot & XP" of the encounter wizard (encounter overhaul, phase E2):
 * the loot mode, the extra loot of the encounter with coins, a row per
 * opponent group that opens the loot each of its creatures carries (the stat
 * block's gear until the DM changes it) and its XP, and the difficulty.
 * Players never see any of this before the distribution.
 */
import { useMemo, useState, type ReactNode } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import { PictureOrIcon } from '../base/EntityAvatar';
import Icon from '../base/Icon';
import NumberField from '../base/NumberField';
import NumberStepper from '../base/NumberStepper';
import PictureRow from '../base/PictureRow';
import SearchField from '../base/SearchField';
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
import { chooseByArrow } from '../../lib/ui/choice-group';
import { useSrdPicture } from '../../lib/srd/useSrdPicture';
import { KIND_ICONS } from '../character/sheet/itemIcons';
import SourcePicture, { useSourceImages, type PictureSources } from './SourcePicture';
import type { LootContext, LootItemOption } from './useLootContext';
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
    return needle ? context.items.filter((item) => !item.disabled && item.label.toLocaleLowerCase().includes(needle)).slice(0, MATCHES) : [];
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
    <div className="space-y-3">
      {lines.length > 0 ? (
        <ul className="realm-surface realm-list-rule realm-picture-rows realm-count-rows">
          {lines.map((line, index) => {
            const item = context.byRef.get(line.ref);
            const name = item?.label ?? l.unknownItem;
            return (
              <PictureRow
                key={`${line.ref}|${line.condition ?? ''}`}
                picture={<ItemPicture item={item} />}
                name={name}
                end={
                  <span className="realm-participant__end">
                    {context.stages.length > 0 && (
                      <SelectField<string> label={formatMessage(l.stageOf, { name })} hideLabel value={line.condition ?? ''} options={stageOptions} onChange={(condition) => update(index, { condition: condition || undefined })} className="w-36" />
                    )}
                    <NumberStepper
                      value={line.quantity}
                      min={1}
                      max={LOOT_QUANTITY_MAX}
                      onChange={(quantity) => update(index, { quantity })}
                      label={formatMessage(l.quantityOf, { name })}
                      decreaseLabel={dictionary.encounters.countLess}
                      increaseLabel={dictionary.encounters.countMore}
                      remove={{ label: formatMessage(dictionary.encounters.wizard.removeNamed, { name }), onRemove: () => onChange(lines.filter((_, at) => at !== index)) }}
                    />
                  </span>
                }
              />
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-fg-secondary">{l.noItems}</p>
      )}
      {lines.length < LOOT_LINES_MAX && (
        <div className="space-y-2">
          <SearchField label={label} hideLabel value={query} onChange={setQuery} placeholder={l.addItem} clearLabel={dictionary.ui.clearSearch} />
          {matches.length > 0 && (
            <ul className="realm-surface realm-list-rule realm-picture-rows">
              {matches.map((item) => (
                <PictureRow key={item.ref} picture={<ItemPicture item={item} />} name={item.label} onOpen={() => add(item.ref)} end={<Icon name="plus" className="shrink-0 text-accent" />} />
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** The picture of an item, or the symbol of its kind; the name stands beside it */
function ItemPicture({ item }: { item: LootItemOption | undefined }) {
  const src = useSrdPicture('item', item?.image?.path);
  return (
    <span className="realm-fight-symbol" data-picture={src ? 'true' : undefined} aria-hidden="true">
      <PictureOrIcon src={src} crop={item?.image?.crops?.avatar} icon={KIND_ICONS[item?.kind ?? 'gear']} />
    </span>
  );
}

/** The items did not load: asks for them again, or offers to load the page again when a file of it is missing */
export function LootItemsFailed({ dictionary, reason, retry }: { dictionary: TranslationDictionary; reason: 'items' | 'code'; retry: () => void }) {
  const l = dictionary.encounters.loot;
  const code = reason === 'code';
  return (
    <div className="space-y-3">
      <Alert tone="danger">{code ? l.itemsFailedReload : l.itemsFailed}</Alert>
      <Button icon="rotate-ccw" onClick={code ? reloadPage : retry}>
        {code ? dictionary.ui.reload : dictionary.srdEntry.retry}
      </Button>
    </div>
  );
}

export interface LootStepProps extends PictureSources {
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
  const [open, setOpen] = useState<string | null>(null);
  const groups = opponentGroups(participants);
  const images = useSourceImages(groups, props.imagesFor);
  if (props.missing) return props.missing;
  if (!context || !facts) return <Icon name="loader" className="animate-spin text-accent" />;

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
    const generated = generateLoot(opponents, context.items.filter((item) => !item.disabled), () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32);
    const coins = Object.fromEntries(Object.entries(generated.coins).filter(([, amount]) => (amount ?? 0) > 0)) as Record<string, number>;
    props.onChange({ loot: { ...(generated.items.length > 0 ? { items: generated.items } : {}), ...(Object.keys(coins).length > 0 ? { coins } : {}) } });
  };

  const setCoin = (coin: string, amount: number | null) => {
    const coins = { ...(loot.coins ?? {}) };
    if (amount && amount > 0) coins[coin] = amount;
    else delete coins[coin];
    props.onChange({ loot: { ...loot, coins } });
  };

  const opened = groups.find((item) => item.key === open);
  const factsOf = (item: PreparedParticipant) => {
    const key = factsKey(item);
    return key ? facts.get(key) : undefined;
  };
  const linesOf = (item: PreparedParticipant) => item.loot ?? factsOf(item)?.gear ?? [];
  const countLine = (line: LootLine) => (line.quantity > 1 ? `${line.quantity} × ${context.lineLabel(line)}` : context.lineLabel(line));

  return (
    <div className="space-y-8">
      <LootModeChooser dictionary={props.dictionary} value={props.lootMode} onChange={(lootMode) => props.onChange({ lootMode })} />

      <section className="space-y-3" aria-labelledby="loot-extra">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <h3 id="loot-extra" className="realm-fight-heading">
            {l.extra}
          </h3>
          {props.lootMode === 'semi' && (
            <Button size="sm" icon="dices" onClick={suggest}>
              {loot.items || loot.coins ? l.reroll : l.suggest}
            </Button>
          )}
        </div>
        {props.lootMode === 'semi' && <p className="text-xs text-fg-secondary">{l.suggestHint}</p>}
        <div className="grid grid-cols-[repeat(auto-fit,minmax(5.5rem,1fr))] gap-3">
          {STANDARD_COINS.map((coin) => (
            <NumberField key={coin} label={dictionary.currencies.coins[coin].abbr} value={loot.coins?.[coin] ?? null} onChange={(amount) => setCoin(coin, amount)} min={0} max={10_000_000} optional />
          ))}
        </div>
        <LinesEditor dictionary={dictionary} context={context} lines={loot.items ?? []} emptyStage="default" label={l.addExtra} onChange={(items) => props.onChange({ loot: { ...loot, items } })} />
      </section>

      <section className="space-y-3" aria-labelledby="loot-groups">
        <h3 id="loot-groups" className="realm-fight-heading">
          {l.carried}
        </h3>
        {groups.length === 0 ? (
          <p className="text-sm text-fg-secondary">{l.noOpponents}</p>
        ) : (
          <ul className="realm-surface realm-list-rule realm-picture-rows">
            {groups.map((item) => {
              const name = nameOf(item);
              const xp = item.xp ?? factsOf(item)?.xp;
              const carried = linesOf(item).map(countLine).join(', ') || l.nothing;
              return (
                <PictureRow
                  key={item.key}
                  picture={<SourcePicture of={item} images={images} portraits={props.portraits} faceOf={props.faceOf} />}
                  name={item.count > 1 ? formatMessage(l.each, { name }) : name}
                  detail={props.xpUsed && xp !== undefined ? `${carried}, ${formatMessage(l.xpOnly, { xp })}` : carried}
                  onOpen={() => setOpen(item.key)}
                  end={<Icon name="chevron-right" className="shrink-0 text-fg-secondary" />}
                />
              );
            })}
          </ul>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="loot-xp">
        <h3 id="loot-xp" className="realm-fight-heading">
          {props.xpUsed ? l.xpAndDifficulty : l.difficulty}
        </h3>
        {props.xpUsed && <NumberField label={l.xpTotal} value={props.xp} onChange={(xp) => props.onChange({ xp: xp === null ? null : Math.min(XP_MAX, xp) })} min={0} max={XP_MAX} optional hint={formatMessage(l.xpTotalHint, { xp: sumXp })} className="max-w-xs" />}
        {difficulty ? (
          <Alert tone={difficulty === 'deadly' ? 'danger' : difficulty === 'high' ? 'warning' : 'info'}>
            {formatMessage(l.difficultyLine, { difficulty: l.difficulties[difficulty], xp: totalXp, low: budget.low, moderate: budget.moderate, high: budget.high, count: props.levels.length })}
            {(difficulty === 'trivial' || difficulty === 'deadly') && <span className="block text-xs">{l.difficultyOwnBand}</span>}
          </Alert>
        ) : (
          <p className="text-sm text-fg-secondary">{l.noCharacters}</p>
        )}
      </section>

      {opened && (
        <Dialog
          open
          keepsInput
          title={nameOf(opened)}
          description={opened.count > 1 ? l.eachCarries : l.carries}
          onClose={() => setOpen(null)}
          closeLabel={dictionary.ui.close}
          footer={
            <>
              {opened.loot && factsOf(opened) && <Button onClick={() => setGroup(opened.key, { loot: undefined })}>{l.backToGear}</Button>}
              <Button variant="primary" onClick={() => setOpen(null)}>
                {t.factions.done}
              </Button>
            </>
          }
        >
          <div className="space-y-5">
            <LinesEditor dictionary={dictionary} context={context} lines={linesOf(opened)} emptyStage="random" label={formatMessage(l.addItemTo, { name: nameOf(opened) })} onChange={(next) => setGroup(opened.key, { loot: next })} />
            {opened.source === 'npc' && <p className="text-sm text-fg-secondary">{formatMessage(l.fromInventory, { name: nameOf(opened) })}</p>}
            {props.xpUsed && (
              <NumberField
                label={l.xpEach}
                value={opened.xp ?? factsOf(opened)?.xp ?? null}
                onChange={(xp) => setGroup(opened.key, { xp: xp === null || xp === factsOf(opened)?.xp ? undefined : Math.min(XP_MAX, xp) })}
                min={0}
                max={XP_MAX}
                optional
                className="max-w-40"
              />
            )}
          </div>
        </Dialog>
      )}
    </div>
  );
}

/** Suggestions need the loot step, which quick encounters skip */
const QUICK_LOOT_MODES = ['auto', 'manual'] as const;

/**
 * The loot mode of one encounter (P8.3, plan 20261219_plan_ui_feedback_round.md),
 * each with a line on what it does. The generator modes are a house rule
 * ([LEGAL-3]). Quick encounters have no loot step, so they leave out the
 * suggestions and the extra loot (`quick`).
 */
export function LootModeChooser({ dictionary, value, onChange, quick = false }: { dictionary: TranslationDictionary; value: LootMode; onChange: (mode: LootMode) => void; quick?: boolean }) {
  const l = dictionary.encounters.loot;
  const modes = quick ? QUICK_LOOT_MODES : LOOT_MODES;
  return (
    <div role="radiogroup" aria-label={l.mode} className="realm-surface realm-list-rule realm-picture-rows">
      {modes.map((mode) => (
        <div key={mode}>
          <button type="button" role="radio" aria-checked={value === mode} className="realm-picture-rows__link realm-fight-target" onKeyDown={chooseByArrow} onClick={() => value !== mode && onChange(mode)}>
            <span className="realm-fight-mark" aria-hidden="true">
              <Icon name="check" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="realm-picture-rows__name">{l.modes[mode]} {mode !== 'manual' && <Tag variant="gold">{dictionary.ui.houseRule}</Tag>}</span>
              <span className="realm-picture-rows__detail">{quick && mode === 'manual' ? l.quickManualHint : l.modeHints[mode]}</span>
            </span>
          </button>
        </div>
      ))}
    </div>
  );
}
