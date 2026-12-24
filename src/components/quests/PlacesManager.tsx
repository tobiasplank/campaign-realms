/**
 * DM roles: the notice boards with their show rule (plan
 * 20261219_plan_ui_feedback_round, F3.2). The whereabouts that decide who is
 * at a place are set on the world page and in the cockpit
 * (`WhereaboutsEditor`, plan 20261220_plan_session_and_sheet_polish.md,
 * phase 6). The show rule of a shop is set in the shop editor.
 */
import { useMemo, useState } from 'react';
import Button from '../base/Button';
import ActionMenu from '../base/ActionMenu';
import { useConfirmation } from '../base/ConfirmBar';
import Icon from '../base/Icon';
import SegmentedControl from '../base/SegmentedControl';
import type { NamedOption } from './QuestsApp';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/quests';
import type { Identity } from '../../lib/crypto/identity';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { OpenShop } from '../../lib/shops';
import type { QuestRecipients } from '../../lib/quests';
import { boardPlaceOf, hiddenWithoutPlace, shopOfBoard, SHOW_RULES, type ShowRule } from '../../lib/quests/board';
import { placeKeys } from '../../lib/quests/placeKeys';
import BoardForm, { NEW_BOARD, boardDraftOf, type BoardDraft } from './BoardForm';
import { deleteBoard, saveBoard, type OpenBoard, type Places } from '../../lib/quests/places';
import { worldPath, type WorldGraph } from '../../lib/world';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';

interface PlacesManagerProps {
  campaignId: string;
  dictionary: TranslationDictionary;
  keys: CampaignKeys;
  identity: Identity;
  graph: WorldGraph | null;
  reloadGraph: () => Promise<void>;
  places: Places;
  /** Shops a board may hang in; null while the shops module is off or they are unknown */
  shops: readonly OpenShop[] | null;
  recipients: QuestRecipients | null;
  parties: NamedOption[];
  characters: NamedOption[];
  /** Notices per board id */
  noticeCount: (boardId: string) => number;
  onChanged: () => Promise<void>;
}

export function placePath(graph: WorldGraph | null, worldId: string | null): string | null {
  if (!worldId || !graph) return null;
  const path = worldPath(graph, worldId);
  return path.length > 0 ? path.map((node) => node.payload.title).join(' › ') : null;
}

/** Where a board hangs: the place, and before it the shop, for readers who can open it */
export function boardPlaceLabel(graph: WorldGraph | null, board: OpenBoard, shops: readonly OpenShop[]): string | null {
  return [(shopOfBoard(board.id, shops) ?? shops.find((shop) => shop.id === board.payload.shopId))?.payload.name, placePath(graph, boardPlaceOf(board, shops))].filter(Boolean).join(' · ') || null;
}

export default function PlacesManager(props: PlacesManagerProps) {
  const { dictionary, graph, recipients } = props;
  const b = dictionary.quests.boards;
  const [draft, setDraft] = useState<BoardDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const nameOf = useMemo(() => new Map(props.characters.map((character) => [character.id, character.name])), [props.characters]);
  const active = useMemo(() => (recipients?.memberships ?? []).filter((row) => row.status === 'active'), [recipients]);
  // The audience key of a place, for the saved whereabouts
  const placeKey = useMemo(() => (graph && recipients ? placeKeys(graph, props.places.whereabouts, recipients) : null), [graph, recipients, props.places.whereabouts]);

  const seesLabel = (board: OpenBoard, worldId: string | null): string => {
    const { show } = board.payload;
    if (show === 'hidden' || hiddenWithoutPlace(board, props.shops ?? [])) return b.seesNobody;
    if (show === 'always' || !worldId) return b.seesAll;
    const key = placeKey?.(worldId) ?? 'gm';
    if (key === 'gm') return b.seesNobody;
    const ids = new Set(key.split(' ').map((token) => token.slice(2)));
    // Whole parties by their name, the rest by character
    const names: string[] = [];
    const covered = new Set<string>();
    for (const party of props.parties) {
      const members = active.filter((row) => row.partyId === party.id).map((row) => row.characterId);
      if (members.length > 0 && members.every((id) => ids.has(id))) {
        names.push(party.name);
        members.forEach((id) => covered.add(id));
      }
    }
    for (const id of ids) if (!covered.has(id)) names.push(nameOf.get(id) ?? '?');
    return names.join(', ');
  };

  const confirmation = useConfirmation(b.cancel);

  const run = async (work: () => Promise<void>, done: string) => {
    setBusy(true);
    try {
      await work();
      showToast(done);
      await props.onChanged();
    } catch (err) {
      console.error('[quests] Saving places failed:', err);
      showToast(b.saveFailed, 'danger');
    } finally {
      setBusy(false);
    }
  };

  const setBoardShow = (board: OpenBoard, show: ShowRule) => {
    if (!placeKey || !recipients) return;
    const { audience: _old, shopId: _shop, ...rest } = board.payload;
    const worldId = boardPlaceOf(board, props.shops ?? []);
    if (show === 'place' && !worldId) {
      showToast(shopOfBoard(board.id, props.shops ?? []) ? b.shopPlaceRequired : b.placeRequired, 'danger');
      return;
    }
    void run(async () => {
      await saveBoard(props.campaignId, { ...rest, worldId, show }, shopOfBoard(board.id, props.shops ?? []), board, placeKey, recipients, props.keys, props.identity);
    }, b.showSaved);
  };

  const rows = props.places.boards.map((board) => ({
    id: board.id,
    name: board.payload.name,
    worldId: boardPlaceOf(board, props.shops ?? []),
    show: board.payload.show,
    detail: formatMessage(b.notices, { count: props.noticeCount(board.id) }),
    board,
  }));

  return (
    <div>
      <section className="realm-surface space-y-4 rounded-xl border border-line-subtle p-5" aria-labelledby="boards-title">
        <div>
          <h2 id="boards-title" className="font-serif text-lg font-bold text-heading">
            {b.boardsTitle}
          </h2>
          <p className="text-xs text-fg-muted">{b.showHint}</p>
        </div>
        {!recipients && <p className="text-xs text-fg-muted">{b.noRecipients}</p>}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[46rem] text-sm">
            <thead>
              <tr className="border-b border-line-subtle text-left font-serif text-xs text-gold">
                <th className="py-2 pr-3 font-semibold">{b.colName}</th>
                <th className="py-2 pr-3 font-semibold">{b.colPlace}</th>
                <th className="py-2 pr-3 font-semibold">{b.colShow}</th>
                <th className="py-2 font-semibold">{b.colSees}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const sees = seesLabel(row.board, row.worldId);
                return [
                  <tr key={row.id} className="border-b border-line-subtle align-middle">
                    <td className="py-3 pr-3">
                      <span className="flex items-center gap-3">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-full border border-line-gold bg-surface-sunken text-gold">
                          <Icon name="scroll-text" />
                        </span>
                        <span>
                          <b className="block font-serif text-heading">{row.name}</b>
                          <span className="text-2xs text-fg-muted">{row.detail}</span>
                        </span>
                      </span>
                    </td>
                    <td className="py-3 pr-3 text-fg-secondary">
                      <span className="inline-flex items-center gap-1">
                        <Icon name="map-pin" />
                        {boardPlaceLabel(graph, row.board, props.shops ?? []) ?? b.noPlace}
                      </span>
                    </td>
                    <td className="py-3 pr-3">
                      <SegmentedControl
                        label={`${b.colShow}: ${row.name}`}
                        value={row.show}
                        onChange={(show) => setBoardShow(row.board, show)}
                        options={SHOW_RULES.map((value) => ({ value, label: b.show[value] }))}
                        className="!flex-nowrap whitespace-nowrap"
                      />
                    </td>
                    <td className="py-3">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className={`rounded-full px-2 py-0.5 text-2xs font-semibold ${sees === b.seesNobody ? 'text-fg-muted' : 'bg-accent/15 text-accent'}`}>{sees}</span>
                        <ActionMenu
                          label={formatMessage(b.boardActions, { name: row.name })}
                          busy={busy}
                          items={[
                            { id: 'edit', label: b.editBoard, icon: 'pencil', onSelect: () => setDraft(boardDraftOf(row.board, props.shops)) },
                            {
                              id: 'delete',
                              label: b.deleteBoard,
                              icon: 'trash',
                              tone: 'danger',
                              onSelect: () =>
                                confirmation.ask({
                                  key: row.id,
                                  text: formatMessage(b.deleteBoardQuestion, { name: row.name }),
                                  label: b.deleteBoard,
                                  run: () => run(() => deleteBoard(props.campaignId, row.board, props.shops ?? [], props.keys, props.identity), b.boardDeleted),
                                }),
                            },
                          ]}
                        />
                      </span>
                    </td>
                  </tr>,
                  confirmation.bar(row.id) && (
                    <tr key={`${row.id}-confirm`}>
                      <td colSpan={4} className="pb-3">
                        {confirmation.bar(row.id)}
                      </td>
                    </tr>
                  ),
                ];
              })}
            </tbody>
          </table>
        </div>
        {draft ? (
          <div className="rounded-lg border border-line-gold bg-surface-sunken p-4">
            <BoardForm
              key={draft.board?.id ?? 'new'}
              campaignId={props.campaignId}
              dictionary={dictionary}
              keys={props.keys}
              identity={props.identity}
              graph={graph}
              reloadGraph={props.reloadGraph}
              whereabouts={props.places.whereabouts}
              recipients={recipients}
              shops={props.shops}
              initial={draft}
              onSaved={async () => {
                setDraft(null);
                await props.onChanged();
              }}
              onCancel={() => setDraft(null)}
            />
          </div>
        ) : (
          <Button variant="secondary" size="sm" icon="plus" onClick={() => setDraft(NEW_BOARD)} disabled={!recipients}>
            {b.addBoard}
          </Button>
        )}
      </section>
    </div>
  );
}
