/**
 * An NPC with a stat block on the character sheet (plan
 * 20261229_plan_npc_like_characters.md, phase 2): the same head, search and
 * tabs, with the printed values (`blockSheet.ts`) and the entries of the stat
 * block as actions. The play state stays the stat block's own.
 */
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import Alert from '../../base/Alert';
import DetailDrawer from '../../base/DetailDrawer';
import Icon from '../../base/Icon';
import { later } from '../../base/Later';
import CharacterSheetTabs from '../../character/sheet/CharacterSheetTabs';
import CoreStats, { ArmorValue } from '../../character/sheet/CoreStats';
import SheetLayout from '../../character/SheetLayout';
import SrdNotice from '../../content/SrdNotice';
import StatBlock from '../../content/StatBlock';
import { formatChallengeRating } from '../../content/statBlockLines';
import ConditionsBar from '../../play/ConditionsBar';
import PlayPanel from '../../play/PlayPanel';
import { RollModeSwitch } from '../../play/playParts';
import { showSheetConflict } from '../../play/ownPlayState';
import { usePlayState, type Change, type PlayStateRebase, type PlayStateWriter } from '../../play/usePlayState';
import { useRoller } from '../../play/useRoller';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/npcs';
import '../../../i18n/parts/npcPage';
import type { SectionHandle } from '../../../lib/characters/client';
import { campaignSheetContext } from '../../../lib/items/carried';
import { blockWeapons } from '../../../lib/npcs/blockUses';
import { asSheetPlay, blockLimits, blockSheet, fromSheetPlay, shortRestStatBlock } from '../../../lib/npcs/blockSheet';
import { emptyStatBlockPlay, normalizeStatBlockPlay, restStatBlock, type NpcStatBlockPlay, type NpcStatBlockSheet } from '../../../lib/npcs/statBlock';
import { activeConditions, speedWithConditions } from '../../../lib/play/conditions';
import { currentHp, setCondition } from '../../../lib/play/state';
import { formatMessage } from '../../../lib/ui/format';
import { attacksWithout, goneItems, blockGear, withoutAssumed } from '../../../lib/npcs/gearFill';
import { showToast } from '../../../lib/ui/toast';
import Button from '../../base/Button';
import { itemsText } from '../distribution/shared';
import { useBlockUses, type BlockStore } from './useBlockUses';
import { useNpcGear } from './useNpcGear';
import NpcBlockActions, { blockEntries, ownEntries } from './NpcBlockActions';
import type { NpcSheetProps } from './npcSheet';

const RollCard = later(() => import('../../play/RollCard'));

/** A stat block has no class features and no spells of its own list; its creatures are nobody's companions */
const NOTHING_GONE: ReadonlySet<string> = new Set();
const HIDDEN = ['spells', 'features', 'companions'] as const;

export default function NpcBlockSheet({
  npcId,
  sheet: { name: blockName, statBlock, source, assigned },
  handle,
  blockStore,
  onRefused,
  state: opened,
  stateDamaged,
  keyVersion,
  store,
  rebase,
  editHref,
  notice,
  name,
  userId,
  lang,
  dictionary,
  content,
  labels,
  inventory,
  story,
  persona,
  portrait,
  top,
  head,
}: NpcSheetProps & {
  npcId: string;
  sheet: NpcStatBlockSheet;
  handle: SectionHandle;
  /** Stores what rests and which attacks have the values of their weapon; null for whoever may not change it */
  blockStore: BlockStore | null;
  /** What stands on the server has to be read again */
  onRefused: () => void;
  state: { value: NpcStatBlockPlay; handle: SectionHandle } | null;
  /** The play state exists but can't be read */
  stateDamaged: boolean;
  keyVersion: number;
  store: PlayStateWriter<NpcStatBlockPlay>;
  rebase: PlayStateRebase<NpcStatBlockPlay>;
  /** The editor of the stat block; null for whoever may not change it */
  editHref: string | null;
  /** What DM roles are told about the stat block, below its line */
  notice: ReactNode;
}) {
  const t = dictionary.npcs;
  const p = dictionary.characters.play;
  const enabled = !stateDamaged;
  const { data, change: changeUses } = useBlockUses(statBlock, handle, blockStore, (err) => {
    onRefused();
    console.error('[npc] Storing the attacks failed:', err instanceof Error ? err.name : 'unknown');
    showToast(t.failedAction, 'danger');
  });
  const play = usePlayState<NpcStatBlockPlay>({
    keyVersion,
    initial: opened?.value ?? emptyStatBlockPlay(),
    handle: opened?.handle ?? null,
    normalize: useCallback((next: NpcStatBlockPlay) => normalizeStatBlockPlay(next, data), [data]),
    enabled,
    store,
    rebase,
    heard: opened?.handle.revision ?? null,
    onConflict: (own) => showSheetConflict(dictionary, own),
  });
  const { state, update } = play;
  const sheet = useMemo(() => blockSheet(data, { skill: labels.skill, sense: (sense) => dictionary.characters.sheet[sense] }), [data, labels, dictionary]);
  const limits = useMemo(() => blockLimits(data), [data]);
  const gear = useMemo(() => blockGear(data, content), [data, content]);
  // Worn and held as the stat block has it, until somebody changes it
  const shown = useMemo(() => {
    const play = asSheetPlay(state);
    return play.equipped ? play : { ...play, equipped: gear.equipped };
  }, [state, gear]);
  const offer = useNpcGear(npcId, assigned ?? null, gear.items, inventory, dictionary.npcPage.gearReason, dictionary.npcPage.gearDismissed);
  const weaponless = useMemo(() => (inventory && inventory.unreadable === 0 ? attacksWithout(gear.attacks, goneItems(inventory.changes, inventory.book)) : NOTHING_GONE), [inventory, gear]);
  const weapons = useMemo(
    () => blockWeapons(data, sheet, gear, inventory ? campaignSheetContext({ items: [], coins: 0 }, inventory) : {}, state.attuned ?? [], content),
    [data, sheet, gear, inventory, state.attuned, content],
  );
  const [adding, setAdding] = useState<'add' | 'dismiss' | null>(null);
  const answerOffer = async (answer: 'add' | 'dismiss') => {
    setAdding(answer);
    try {
      await offer?.[answer]();
      if (answer === 'add') showToast(dictionary.npcPage.gearAdded);
    } catch (err) {
      console.error('[npc] Answering the gear offer failed:', err instanceof Error ? err.name : 'unknown');
      showToast(t.failedAction, 'danger');
    } finally {
      setAdding(null);
    }
  };
  /** A change of the sheet's shared parts, in the stat block's play state */
  const change = useCallback(
    (next: Change, repeated?: boolean, back?: boolean) =>
      update(
        (now) => {
          const before = asSheetPlay(now);
          const after = withoutAssumed(before, typeof next === 'function' ? next(before) : next, gear.equipped);
          return after === before ? now : fromSheetPlay(after, now);
        },
        repeated,
        back,
      ),
    [update, gear],
  );
  const down = state.damage >= limits.maxHp;
  const conditions = useMemo(() => ({ active: activeConditions(state.conditions ?? [], 0, down), exhaustion: 0 }), [state.conditions, down]);
  const roller = useRoller(userId, name, dictionary, conditions);
  const entries = useMemo(() => [...blockEntries(data, blockStore !== null), ...ownEntries(weapons, (ref) => content.get('item', ref)?.name)], [data, blockStore, weapons, content]);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const blockTitle = labels.text(blockName);

  const vitals = (
    <PlayPanel
      state={shown}
      limits={limits}
      onChange={change}
      roller={roller}
      dictionary={dictionary}
      labels={labels}
      creature={{ shortRest: () => update((now) => shortRestStatBlock(now, data)), longRest: () => update(restStatBlock) }}
      armor={<ArmorValue sheet={sheet} labels={labels} dictionary={dictionary} />}
    />
  );
  const brief = { hp: currentHp(shown, limits), max: limits.maxHp, temp: shown.tempHp, armor: sheet.armorClass.value };
  const conditionsBar = (
    <ConditionsBar
      row
      lang={lang}
      set={state.conditions ?? []}
      onSet={(condition, on) => change((now) => setCondition(now, condition, on))}
      active={conditions.active}
      dictionary={dictionary}
      disabled={!enabled}
      title={formatMessage(dictionary.characters.companions.conditionsTitle, { name })}
      hint={dictionary.characters.companions.conditionsHint}
    />
  );
  const bar = (
    <div className="flex flex-wrap items-center justify-between gap-3 realm-surface px-4 py-2">
      <p className="flex min-w-0 flex-wrap items-center gap-x-2 text-sm text-fg-secondary">
        <Icon name="scroll-text" className="text-accent" />
        {dictionary.npcPage.block}
        <button type="button" className="realm-details-link font-semibold" aria-haspopup="dialog" aria-label={formatMessage(dictionary.npcPage.blockShow, { name: blockTitle })} onClick={() => setOpen(true)}>
          {blockTitle}
        </button>
      </p>
      {editHref && (
        <a className="realm-btn realm-btn--secondary realm-btn--sm" href={editHref}>
          <Icon name="pencil" />
          {t.statBlock.edit}
        </a>
      )}
    </div>
  );
  return (
    <>
      {top(play.saving)}
      <RollCard dictionary={dictionary} />
      <SheetLayout
        head={head({
          about: [blockTitle, formatMessage(t.statBlock.cr, { cr: formatChallengeRating(data.challengeRating) })].join(', '),
          vitals,
          status: conditionsBar,
          values: <CoreStats sheet={sheet} labels={labels} dictionary={dictionary} roller={roller} speed={speedWithConditions(sheet.speed, conditions.active, 0)} />,
          brief,
        })}
      >
      <CharacterSheetTabs
        brief={{ name, values: brief }}
        notices={
          <>
            {down && <p className="text-xs text-warning">{t.statBlock.down}</p>}
            {stateDamaged && <Alert tone="warning">{p.stateDamaged}</Alert>}
            {play.failed && <Alert tone="danger">{p.saveFailed}</Alert>}
          </>
        }
        sheet={sheet}
        build={null}
        story={story}
        notes=""
        content={content}
        labels={labels}
        dictionary={dictionary}
        lang={lang}
        userId={userId}
        roller={roller}
        play={{ state: shown, limits, onChange: change }}
        toolbar={() => (
          <div className="space-y-4">
            {bar}
            {notice}
            <RollModeSwitch roller={roller} dictionary={dictionary} conditions={conditions} lang={lang} />
          </div>
        )}
        inventory={inventory}
        portrait={portrait}
        hiddenParts={HIDDEN}
        persona={persona}
        creature={{
          entries,
          gear: offer && (
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3 realm-surface px-4 py-2">
              <p className="min-w-0 flex-1 basis-64 text-sm text-fg-secondary">
                {formatMessage(dictionary.npcPage.gearOffer, { items: itemsText(offer.items, (line) => ('ref' in line ? labels.entry('item', line.ref) : line.name), lang) })}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button variant="ghost" size="sm" busy={adding === 'dismiss'} disabled={adding === 'add'} onClick={() => void answerOffer('dismiss')}>
                  {dictionary.npcPage.gearDismiss}
                </Button>
                <Button variant="secondary" size="sm" icon="package" busy={adding === 'add'} disabled={adding === 'dismiss'} onClick={() => void answerOffer('add')}>
                  {dictionary.npcPage.gearAdd}
                </Button>
              </div>
            </div>
          ),
          actions: <NpcBlockActions data={data} weaponless={weaponless} state={state} update={update} enabled={enabled} roller={roller} name={name} weapons={weapons} onUses={blockStore && changeUses} labels={labels} dictionary={dictionary} lang={lang} />,
        }}
      />
      </SheetLayout>
      <DetailDrawer open={open} title={name} subtitle={blockTitle} onClose={close} closeLabel={dictionary.ui.close}>
        {/* Copied from the SRD and changed in the campaign: adapted SRD text (audit WP-07) */}
        <StatBlock name={blockName} data={statBlock} locale={lang} dictionary={dictionary} />
        {source === 'srd' && <SrdNotice dictionary={dictionary} taken edition={data.edition} />}
      </DetailDrawer>
    </>
  );
}
