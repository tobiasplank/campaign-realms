/**
 * Form for a notice board (DM roles): name, place and show rule (plan
 * 20261219_plan_ui_feedback_round, F3.2). Used by the board management and,
 * in a dialog, wherever a board is needed on the spot: the empty quest
 * overview and the quest editor, which goes on with the new board chosen.
 * There is no general board of its own; a DM who wants one creates it.
 */
import { useMemo, useState } from 'react';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import SegmentedControl from '../base/SegmentedControl';
import SelectField from '../base/SelectField';
import TextField from '../base/TextField';
import WorldPicker from '../world/WorldPicker';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/codex';
import '../../i18n/parts/quests';
import '../../i18n/parts/world';
import type { Identity } from '../../lib/crypto/identity';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { QuestRecipients } from '../../lib/quests';
import type { OpenShop } from '../../lib/shops';
import { BOARD_LIMITS, boardPlaceLock, boardPlaceOf, shopOfBoard, SHOW_RULES, type ShowRule } from '../../lib/quests/board';
import type { WhereaboutsPayload } from '../../lib/world/whereabouts';
import { placeKeys } from '../../lib/quests/placeKeys';
import { saveBoardInShop, type OpenBoard } from '../../lib/quests/places';
import { worldPath, type WorldGraph } from '../../lib/world';
import { showToast } from '../../lib/ui/toast';
import { formatMessage } from '../../lib/ui/format';

export interface BoardDraft {
  board: OpenBoard | null;
  name: string;
  worldId: string | null;
  /** Shop the board hangs in */
  shopId: string | null;
  show: ShowRule;
  /** False when the shops were not loaded yet: whether the board hangs in one is unknown */
  shopsKnown: boolean;
}

export const NEW_BOARD: BoardDraft = { board: null, name: '', worldId: null, shopId: null, show: 'place', shopsKnown: true };

export function placePath(graph: WorldGraph | null, worldId: string | null): string | null {
  if (!worldId || !graph) return null;
  const path = worldPath(graph, worldId);
  return path.length > 0 ? path.map((node) => node.payload.title).join(' › ') : null;
}

/** The form's values for a stored board */
export const boardDraftOf = (board: OpenBoard, shops: readonly OpenShop[] | null): BoardDraft => ({
  board,
  name: board.payload.name,
  worldId: boardPlaceOf(board, shops ?? []),
  shopId: shopOfBoard(board.id, shops ?? [])?.id ?? null,
  show: board.payload.show,
  shopsKnown: shops !== null,
});

export interface BoardFormProps {
  campaignId: string;
  dictionary: TranslationDictionary;
  keys: CampaignKeys;
  identity: Identity;
  graph: WorldGraph | null;
  reloadGraph: () => Promise<void>;
  whereabouts: WhereaboutsPayload;
  recipients: QuestRecipients | null;
  /** Shops the board may hang in; null while they are unknown */
  shops: readonly OpenShop[] | null;
  /** The shops module is off: a board stays in its shop, but none is offered */
  shopsOff: boolean;
  initial: BoardDraft;
  /** After the board is stored; gets its id */
  onSaved: (id: string) => Promise<void> | void;
  onCancel: () => void;
}

export default function BoardForm(props: BoardFormProps) {
  const { dictionary, graph, recipients } = props;
  const b = dictionary.quests.boards;
  const [draft, setDraft] = useState<BoardDraft>(props.initial);
  const [busy, setBusy] = useState(false);
  const worldCreate = useMemo(() => ({ campaignId: props.campaignId, keys: props.keys, identity: props.identity, onCreated: props.reloadGraph }), [props.campaignId, props.keys, props.identity, props.reloadGraph]);
  // Shown by place, a board is stored for the characters there now
  const placeKey = useMemo(() => (graph && recipients ? placeKeys(graph, props.whereabouts, recipients) : null), [graph, recipients, props.whereabouts]);
  // In a shop the board has the shop's place; picking another place takes it out of the shop
  const shops = draft.shopsKnown ? props.shops : null;
  const shopList = shops ?? [];
  const shop = shopList.find((entry) => entry.id === draft.shopId);
  const worldId = shop ? shop.payload.worldId : draft.worldId;
  // `reconcilePlaces` would set the place back to the shop's
  const lock = boardPlaceLock(draft.board !== null, shops !== null, props.shopsOff, shop !== undefined);
  // Without a place nobody would see it
  const placeMissing = draft.show === 'place' && !worldId;
  const name = draft.name.trim().slice(0, BOARD_LIMITS.name);

  const save = async () => {
    if (!name || !placeKey || !recipients || placeMissing) return;
    setBusy(true);
    try {
      const id = await saveBoardInShop(props.campaignId, { v: 1, name, worldId, show: draft.show }, shop, shops, draft.board, placeKey, recipients, props.keys, props.identity);
      showToast(b.boardSaved);
      await props.onSaved(id);
    } catch (err) {
      console.error('[quests] Saving the board failed:', err);
      showToast(b.saveFailed, 'danger');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <TextField label={b.boardName} value={draft.name} onChange={(value) => setDraft({ ...draft, name: value })} maxLength={BOARD_LIMITS.name} required />
      {lock ? (
        <div className="space-y-1">
          <p className="text-xs font-medium text-fg-secondary">{b.boardPlace}</p>
          <p className="text-sm text-fg">{placePath(graph, worldId) ?? b.noPlace}</p>
          <p className="text-2xs text-fg-muted">{lock === 'off' ? formatMessage(b.placeLockedOff, { shop: shop?.payload.name ?? '' }) : b.placeLockedUnknown}</p>
        </div>
      ) : (
        <WorldPicker label={b.boardPlace} graph={graph} value={worldId} onChange={(next) => setDraft({ ...draft, worldId: next, shopId: null })} kind="place" labels={dictionary.world} types={dictionary.codex.types} create={worldCreate} />
      )}
      {!props.shopsOff && shopList.length > 0 && (
        <SelectField
          label={b.boardShop}
          value={draft.shopId ?? ''}
          onChange={(id) => setDraft({ ...draft, shopId: id || null, worldId })}
          options={[{ value: '', label: b.boardShopNone }, ...shopList.map((entry) => ({ value: entry.id, label: entry.payload.name }))]}
          hint={b.boardShopHint}
        />
      )}
      <SegmentedControl label={b.colShow} value={draft.show} onChange={(show) => setDraft({ ...draft, show })} options={SHOW_RULES.map((value) => ({ value, label: b.show[value] }))} />
      <p className="text-2xs text-fg-muted">{b.showHint}</p>
      {placeMissing && <p className="text-2xs font-semibold text-warning">{shop ? b.shopPlaceRequired : b.placeRequired}</p>}
      {!recipients && <p className="text-2xs text-fg-muted">{b.noRecipients}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="primary" size="sm" icon="save" onClick={() => void save()} busy={busy} disabled={!name || !placeKey || placeMissing}>
          {b.saveBoard}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={props.onCancel} disabled={busy}>
          {b.cancel}
        </Button>
      </div>
    </div>
  );
}

/** The form in a dialog, for creating a board without leaving the page */
/** A new board, or with `initial` a stored one to edit */
export function BoardDialog({ open, initial = NEW_BOARD, ...props }: Omit<BoardFormProps, 'initial'> & { open: boolean; initial?: BoardDraft }) {
  const b = props.dictionary.quests.boards;
  return (
    <Dialog open={open} onClose={props.onCancel} title={initial.board ? b.editBoardTitle : b.newBoardTitle} closeLabel={props.dictionary.ui.close}>
      {open && <BoardForm key={initial.board?.id ?? 'new'} {...props} initial={initial} />}
    </Dialog>
  );
}
