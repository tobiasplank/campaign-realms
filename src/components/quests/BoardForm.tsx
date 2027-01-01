/**
 * Form for a notice board (DM roles): name, place and show rule (plan
 * 20261219_plan_ui_feedback_round, F3.2). Used by the board management and,
 * in a dialog, wherever a board is needed on the spot: the empty quest
 * overview and the quest editor, which goes on with the new board chosen.
 * There is no general board of its own; a DM who wants one creates it.
 */
import { useMemo, useRef, useState } from 'react';
import Button from '../base/Button';
import ChoiceRows from '../base/ChoiceRows';
import SelectField from '../base/SelectField';
import TextField from '../base/TextField';
import FormerNote from '../campaign/former/FormerNote';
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
import { BOARD_LIMITS, boardPlaceLock, SHOW_RULES } from '../../lib/quests/board';
import type { WhereaboutsPayload } from '../../lib/world/whereabouts';
import { placeKeys } from '../../lib/quests/placeKeys';
import { BoardChangedError, BoardNotHungError, boardRows, saveBoardInShop, type BoardTry } from '../../lib/quests/places';
import type { WorldGraph } from '../../lib/world';
import { uuidV7 } from '../../lib/crypto/campaignContent';
import { showToast } from '../../lib/ui/toast';
import { formatMessage } from '../../lib/ui/format';
import { placePath, type BoardDraft } from './boardDraft';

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
  // One id for every try, so saving again goes on with a board the last try already stored
  const target = useRef({ id: draft.board?.id ?? uuidV7(), previousShopId: draft.shopId, tries: [] as BoardTry[] });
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
      const id = await saveBoardInShop(props.campaignId, { v: 1, name, worldId, show: draft.show }, shop, shops !== null, { ...target.current, previous: draft.board }, placeKey, recipients, props.keys, props.identity);
      showToast(b.boardSaved);
      await props.onSaved(id);
    } catch (err) {
      console.error('[quests] Saving the board failed:', err);
      const changed = err instanceof BoardChangedError;
      // Nothing was stored when someone else changed the board
      if (!changed) target.current.tries.push({ name, worldId, show: draft.show, shopId: shop?.id ?? null });
      showToast(changed ? b.changedMeanwhile : err instanceof BoardNotHungError ? formatMessage(b.savedNotHung, { shop: shop?.payload.name ?? '' }) : b.saveFailed, changed ? 'warning' : 'danger');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <FormerNote rows={draft.board ? boardRows(draft.board) : []} isDm />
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
      <ChoiceRows label={b.colShow} value={draft.show} onChange={(show) => setDraft({ ...draft, show })} options={SHOW_RULES.map((value) => ({ value, label: b.show[value], detail: b.showDetails[value] }))} />
      {placeMissing && <p className="font-semibold text-warning">{shop ? b.shopPlaceRequired : b.placeRequired}</p>}
      {!recipients && <p className="text-2xs text-fg-muted">{b.noRecipients}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="primary" onClick={() => void save()} busy={busy} disabled={!name || !placeKey || placeMissing}>
          {b.saveBoard}
        </Button>
        <Button type="button" variant="ghost" onClick={props.onCancel} disabled={busy}>
          {b.cancel}
        </Button>
      </div>
    </div>
  );
}
