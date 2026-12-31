/**
 * Window of a rules item in the inventory (redesign, stage 6): what can be
 * done with it stands first (put on or take off, attune, count, container,
 * repair, give away), then its values and its text. Everything a drag does
 * on a computer works here with a tap.
 */
import { Fragment, useState, type ReactNode } from 'react';
import ActionMenu, { type ActionMenuItem } from '../../base/ActionMenu';
import Button from '../../base/Button';
import ConfirmBar from '../../base/ConfirmBar';
import ConfirmButton from '../../base/ConfirmButton';
import DetailDrawer from '../../base/DetailDrawer';
import Icon, { type IconName } from '../../base/Icon';
import NumberStepper from '../../base/NumberStepper';
import RulesText from '../../base/RulesText';
import QuestSign from '../../quests/QuestSign';
import { AiStageTag } from '../../campaign/assistant/AiTag';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/aiMark';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/items';
import '../../../i18n/parts/questMarks';
import '../../../i18n/parts/wearers';
import { cardKind, cardRarity } from '../../../lib/items/cards';
import { ATTUNEMENT_MAX } from '../../../lib/play/state';
import type { ContentEntry } from '../../../lib/rules/srd521/types';
import { entryImage } from '../../../lib/srd/entryImage';
import type { QuestSignMark } from '../../../lib/quests/questItems';
import { formatMessage } from '../../../lib/ui/format';
import ItemSymbol from './ItemSymbol';
import { KIND_ICONS } from './itemIcons';
import type { ItemCard } from './ItemCards';
import WearStroke from './WearStroke';
import { FillSlider } from './NeedsBars';
import RarityName from './RarityName';
import '../../../styles/play.css';
import '../../../styles/sheet.css';

export interface ItemWindowProps {
  item: ContentEntry<'item'>;
  itemRef: string;
  name: string;
  text: string;
  facts: [string, string][];
  level: ItemCard['level'];
  /** The slot it is worn in; `canEquip`: it fits one and a piece is free, `blocked`: the id of what says why it can't be put on now */
  worn: { slot: string | null; canEquip: boolean; blocked: string | null; onEquip: () => void; onTakeOff: () => void; onChange: () => void } | null;
  /** Attuned items; null where it needs none or nothing is tracked */
  attunement: { attuned: readonly string[]; onAttune: (ref: string, attuned: boolean) => void } | null;
  held: number;
  /** The quests that protect it */
  quests: readonly QuestSignMark[];
  /**
   * Takes pieces away; `ask` first where it can't be taken back; null for readers. `warning`: what to ask when
   * so many leave too few for a quest (`warns`: known to ask)
   */
  onRemove: { ask: boolean; warns: (count: number) => boolean; warning: (count: number) => Promise<string | null>; run: (count: number) => void } | null;
  /** Where the pieces lie that are not worn, and where they can go; null for containers and where nothing is packed */
  place: { text: string; choices: ActionMenuItem[] } | null;
  /** The condition by name and its repair; null without item conditions */
  condition: { name: string; durability: { left: number; total: number } | null; onRepair: (() => void) | null } | null;
  /** Water, fuel or load in it */
  fill: { label: string; value: number; max: number; text: (value: number) => string; onSet?: (value: number) => void } | null;
  /** Ways to fill or empty it: drink, fill up, refuel */
  fillActions: { id: string; label: string; icon: IconName; disabled?: boolean; onSelect: () => void }[];
  onGive: (() => void) | null;
  /** Uses it up ("Drink") */
  use: { label: string; onUse: () => void } | null;
  /** Notices before and settings after what can be done (who may wear it, setting the condition) */
  notice: ReactNode;
  settings: ReactNode;
  dictionary: TranslationDictionary;
  onClose: () => void;
}

export default function ItemWindow({ item, itemRef, name, text, facts, level, worn, attunement, held, quests, onRemove, place, condition, fill, fillActions, onGive, use, notice, settings, dictionary, onClose }: ItemWindowProps) {
  const e = dictionary.characters.equipment;
  const a = e.attunement;
  const [keep, setKeep] = useState<number | null>(null);
  const kept = Math.min(keep ?? held, held);
  const image = entryImage(item);
  const attuned = attunement?.attuned.includes(itemRef) ?? false;
  const full = !attuned && (attunement?.attuned.length ?? 0) >= ATTUNEMENT_MAX;
  const some = kept < held && kept > 0;
  const gone = some ? held - kept : held;
  const removeLabel = some ? formatMessage(e.throwSome, { count: held - kept }) : e.textItems.throwAway;
  const [warning, setWarning] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const remove = () => {
    onClose();
    onRemove?.run(gone);
  };
  const askOrRemove = async () => {
    setChecking(true);
    const question = (await onRemove?.warning(gone)) ?? null;
    setChecking(false);
    if (question) setWarning(question);
    else remove();
  };
  const row = (icon: IconName, title: string, detail: ReactNode, action: ReactNode) => (
    <li className="flex items-center gap-3 py-1">
      <Icon name={icon} className="shrink-0 text-fg-secondary" />
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-semibold text-fg">{title}</span>
        {detail && <span className="block text-2xs text-fg-muted">{detail}</span>}
      </span>
      {action}
    </li>
  );
  const act = (label: string, onClick: () => void, rest: { disabled?: boolean; 'aria-describedby'?: string } = {}) => (
    <Button variant="ghost" size="sm" onClick={onClick} {...rest}>
      {label}
    </Button>
  );
  const rows = [
    worn &&
      (worn.slot || worn.canEquip) &&
      row(
        'shield-check',
        e.place,
        worn.slot ?? e.notWorn,
        worn.slot ? (
          <span className="flex">
            {act(e.change, worn.onChange)}
            {act(e.takeOff, worn.onTakeOff)}
          </span>
        ) : (
          act(dictionary.wearers.sheet.equip, worn.onEquip, { disabled: worn.blocked !== null, 'aria-describedby': worn.blocked ?? undefined })
        ),
      ),
    attunement && row('sparkles', a.heading, attuned ? formatMessage(a.count, { count: attunement.attuned.length, max: ATTUNEMENT_MAX }) : full ? a.full : a.hint, act(attuned ? a.end : a.attune, () => attunement.onAttune(itemRef, !attuned), { disabled: full })),
    onRemove &&
      row(
        'list-ordered',
        e.sorts.quantity,
        kept < held ? formatMessage(e.countBefore, { count: held }) : null,
        held > 1 ? (
          <NumberStepper label={formatMessage(e.countOf, { item: name })} value={kept} min={0} max={held} onChange={(next) => {
              setKeep(next);
              setWarning(null);
            }} decreaseLabel={e.countLess} increaseLabel={e.countMore} />
        ) : (
          <span className="realm-num px-3 text-lg">{held}</span>
        ),
      ),
    place && row('backpack', e.liesIn, place.text, place.choices.length > 0 && <ActionMenu label={e.repack} trigger={{ icon: 'chevron-down', className: 'realm-btn realm-btn--ghost realm-btn--sm', text: e.repack }} items={place.choices} />),
    condition && row('wrench', dictionary.itemConditions.condition, <span id="item-condition">{condition.durability ? `${condition.name}, ${formatMessage(e.durabilityLeft, { left: Math.round(condition.durability.left), total: condition.durability.total })}` : condition.name}</span>, condition.onRepair && act(dictionary.itemConditions.repair, condition.onRepair)),
    onGive && row('gift', e.giveAway, e.giveAwayHint, act(e.giveAwayShort, onGive)),
  ].filter(Boolean);

  return (
    <DetailDrawer
      open
      title={name}
      picture={
        <span className="realm-item-picture">
          <ItemSymbol image={image} icon={KIND_ICONS[cardKind(itemRef, item.data)]} className="realm-item-picture__frame" />
          {level && <WearStroke level={level} />}
        </span>
      }
      note={<RarityName rarity={cardRarity(item.data)} dictionary={dictionary} />}
      onClose={onClose}
      closeLabel={dictionary.ui.close}
      footer={
        use ? (
          <Button
            variant="primary"
            fullWidth
            onClick={() => {
              onClose();
              use.onUse();
            }}
          >
            {use.label}
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-5">
        <AiStageTag labels={dictionary.aiMark} marked={item.ai} />
        {notice}
        {quests.length > 0 && (
          <ul className="space-y-1 text-xs">
            {quests.map((quest) => (
              <li key={quest.questId}>
                <QuestSign quest={quest} dictionary={dictionary} />
              </li>
            ))}
          </ul>
        )}
        {(rows.length > 0 || fill) && (
          <div className="space-y-3">
            {rows.length > 0 && (
              <ul className="realm-surface realm-list-rule px-4 py-1">
                {rows.map((entry, index) => (
                  // The rows are fixed by the item; none moves while the window is open
                  <Fragment key={index}>{entry}</Fragment>
                ))}
              </ul>
            )}
            {fill && (
              <div>
                <FillSlider label={fill.label} value={fill.value} max={fill.max} text={fill.text} onSet={fill.onSet} />
                {fillActions.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {fillActions.map((action) => (
                      <Button key={action.id} size="sm" variant="ghost" icon={action.icon} disabled={action.disabled} onClick={action.onSelect}>
                        {action.label}
                      </Button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
        <dl className="realm-item-facts">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        {text && <RulesText text={text} />}
        {settings}
        {onRemove && (
          <div className={warning ? undefined : 'text-center'}>
            {warning ? (
              <ConfirmBar
                confirm={{
                  key: itemRef,
                  tone: onRemove.ask ? 'danger' : 'warning',
                  text: warning,
                  label: dictionary.questMarks.dropAnyway,
                  run: async () => remove(),
                }}
                onClose={() => setWarning(null)}
                cancel={dictionary.ui.cancel}
              />
            ) : onRemove.ask && !onRemove.warns(gone) ? (
              <ConfirmButton variant="ghost" tone="danger-hover" confirmLabel={e.throwConfirm} onConfirm={() => void askOrRemove()}>
                {removeLabel}
              </ConfirmButton>
            ) : (
              <Button variant="danger" disabled={checking} onClick={() => void askOrRemove()}>
                {removeLabel}
              </Button>
            )}
          </div>
        )}
        {image?.credit && <p className="break-words text-2xs text-fg-muted">{image.credit}</p>}
      </div>
    </DetailDrawer>
  );
}
