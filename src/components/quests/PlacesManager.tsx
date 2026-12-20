/**
 * DM roles: whereabouts of parties and characters, and the notice boards
 * and shops with their show rule (plan 20261219_plan_ui_feedback_round,
 * F3.2). Saving whereabouts or a show rule stores the rows shown by place
 * again for the characters there (`reconcilePlaces`).
 */
import { useMemo, useState } from 'react';
import Button from '../base/Button';
import ActionMenu from '../base/ActionMenu';
import { useConfirmation } from '../base/ConfirmBar';
import Icon from '../base/Icon';
import SegmentedControl from '../base/SegmentedControl';
import UserAvatar from '../base/UserAvatar';
import WorldPicker from '../world/WorldPicker';
import type { NamedOption } from './QuestsApp';
import type { TranslationDictionary } from '../../i18n/en';
import type { Identity } from '../../lib/crypto/identity';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { OpenShop } from '../../lib/shops';
import type { QuestRecipients } from '../../lib/quests';
import { SHOW_RULES, type ShowRule, type WhereaboutsPayload } from '../../lib/quests/board';
import BoardForm, { NEW_BOARD, boardDraftOf, type BoardDraft } from './BoardForm';
import { deleteBoard, placeKeys, reconcilePlaces, saveBoard, saveShopShow, saveWhereabouts, type OpenBoard, type Places } from '../../lib/quests/places';
import { worldPath, type WorldGraph } from '../../lib/world';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';

interface PlacesManagerProps {
  campaignId: string;
  lang: string;
  dictionary: TranslationDictionary;
  keys: CampaignKeys;
  identity: Identity;
  graph: WorldGraph | null;
  reloadGraph: () => Promise<void>;
  places: Places;
  shops: OpenShop[];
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

export default function PlacesManager(props: PlacesManagerProps) {
  const { dictionary, graph, recipients } = props;
  const b = dictionary.quests.boards;
  const [whereabouts, setWhereabouts] = useState<WhereaboutsPayload>(props.places.whereabouts);
  const [draft, setDraft] = useState<BoardDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(whereabouts) !== JSON.stringify(props.places.whereabouts);
  const nameOf = useMemo(() => new Map(props.characters.map((character) => [character.id, character.name])), [props.characters]);
  const active = useMemo(() => (recipients?.memberships ?? []).filter((row) => row.status === 'active'), [recipients]);
  const worldCreate = useMemo(() => ({ campaignId: props.campaignId, keys: props.keys, identity: props.identity, onCreated: props.reloadGraph }), [props.campaignId, props.keys, props.identity, props.reloadGraph]);
  // The audience key of a place, for the saved whereabouts
  const placeKey = useMemo(() => (graph && recipients ? placeKeys(graph, props.places.whereabouts, recipients) : null), [graph, recipients, props.places.whereabouts]);

  const seesLabel = (show: ShowRule, worldId: string | null): string => {
    if (show === 'hidden') return b.seesNobody;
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

  const saveWhere = () =>
    run(async () => {
      await saveWhereabouts(props.campaignId, whereabouts, props.places.whereaboutsHandle, props.keys, props.identity);
      await reconcilePlaces(props.campaignId, props.keys, props.identity, props.lang);
    }, b.whereaboutsSaved);

  const setShow = (shop: OpenShop, show: ShowRule) => {
    if (!placeKey || !recipients) return;
    void run(() => saveShopShow(props.campaignId, shop, show, placeKey, recipients, props.keys, props.identity), b.showSaved);
  };

  const setBoardShow = (board: OpenBoard, show: ShowRule) => {
    if (!placeKey || !recipients) return;
    const { audience: _old, ...rest } = board.payload;
    void run(async () => {
      await saveBoard(props.campaignId, { ...rest, show }, board, placeKey, recipients, props.keys, props.identity);
    }, b.showSaved);
  };

  const membersOf = (partyId: string) => active.filter((row) => row.partyId === partyId).map((row) => row.characterId);
  const partyOf = (characterId: string) => active.find((row) => row.characterId === characterId)?.partyId ?? null;
  const loneCharacters = (recipients?.characters ?? []).map((character) => character.characterId).filter((id) => !partyOf(id));
  const setParty = (partyId: string, worldId: string | null) =>
    setWhereabouts((current) => {
      const parties = { ...current.parties };
      if (worldId) parties[partyId] = worldId;
      else delete parties[partyId];
      return { ...current, parties };
    });
  const setCharacter = (characterId: string, worldId: string | null) =>
    setWhereabouts((current) => {
      const characters = { ...current.characters };
      if (worldId) characters[characterId] = worldId;
      else delete characters[characterId];
      return { ...current, characters };
    });
  const picker = (label: string, value: string | null, onChange: (id: string | null) => void) => (
    <WorldPicker label={label} graph={graph} value={value} onChange={onChange} kind="place" labels={dictionary.world} types={dictionary.codex.types} create={worldCreate} />
  );

  const rows = [
    ...props.places.boards.map((board) => ({ kind: 'board' as const, id: board.id, name: board.payload.name, worldId: board.payload.worldId, show: board.payload.show, detail: `${b.kindBoard} · ${formatMessage(b.notices, { count: props.noticeCount(board.id) })}`, board, shop: null })),
    ...props.shops.map((shop) => ({ kind: 'shop' as const, id: shop.id, name: shop.payload.name, worldId: shop.payload.worldId, show: shop.payload.show ?? (shop.visibility === 'gm' ? 'hidden' : 'always'), detail: b.kindShop, board: null, shop })),
  ];

  return (
    <div className="grid gap-6 2xl:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
      <section className="realm-surface space-y-4 rounded-xl border border-line-subtle p-5" aria-labelledby="whereabouts-title">
        <div>
          <h2 id="whereabouts-title" className="font-serif text-lg font-bold text-heading">
            {b.whereabouts}
          </h2>
          <p className="text-xs text-fg-muted">{b.whereaboutsHint}</p>
        </div>
        {props.parties.map((party) => {
          const members = membersOf(party.id);
          return (
            <div key={party.id} className="space-y-3 border-t border-line-subtle pt-4">
              <div className="flex items-center gap-3">
                <span className="flex">
                  {members.slice(0, 4).map((id, index) => (
                    <UserAvatar key={id} src={null} name={nameOf.get(id) ?? '?'} size="sm" className={index > 0 ? '-ml-2' : ''} />
                  ))}
                </span>
                <span>
                  <b className="block font-serif text-heading">{party.name}</b>
                  <span className="text-xs text-fg-muted">{formatMessage(b.partyMembers, { names: members.map((id) => nameOf.get(id) ?? '?').join(', ') })}</span>
                </span>
              </div>
              {picker(b.place, whereabouts.parties[party.id] ?? null, (id) => setParty(party.id, id))}
              {members.map((id) => {
                const apart = id in whereabouts.characters;
                return (
                  <div key={id} className="ml-4 space-y-2 border-l border-line-subtle pl-3">
                    <p className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span>
                        <b className="text-heading">{nameOf.get(id) ?? '?'}</b>
                        <span className="block text-2xs text-fg-muted">{formatMessage(apart ? b.apart : b.memberOf, { party: party.name })}</span>
                      </span>
                      <Button
                        variant="ghost"
                        size="sm"
                        icon={apart ? 'undo' : 'map-pin'}
                        onClick={() => setCharacter(id, apart ? null : (whereabouts.parties[party.id] ?? null))}
                        disabled={!apart && !whereabouts.parties[party.id]}
                      >
                        {apart ? b.rejoin : b.splitOff}
                      </Button>
                    </p>
                    {apart && picker(b.place, whereabouts.characters[id] ?? null, (world) => setCharacter(id, world))}
                  </div>
                );
              })}
            </div>
          );
        })}
        {loneCharacters.map((id) => (
          <div key={id} className="space-y-2 border-t border-line-subtle pt-4">
            <div className="flex items-center gap-3">
              <UserAvatar src={null} name={nameOf.get(id) ?? '?'} size="sm" />
              <span>
                <b className="block font-serif text-heading">{nameOf.get(id) ?? '?'}</b>
                <span className="text-xs text-fg-muted">{b.noParty}</span>
              </span>
            </div>
            {picker(b.place, whereabouts.characters[id] ?? null, (world) => setCharacter(id, world))}
          </div>
        ))}
        <p className="rounded-lg bg-surface-sunken p-3 text-xs text-fg-secondary">{b.whereaboutsNote}</p>
        <Button variant="primary" icon="save" onClick={() => void saveWhere()} disabled={!dirty || busy} busy={busy && dirty}>
          {b.saveWhereabouts}
        </Button>
      </section>

      <section className="realm-surface space-y-4 rounded-xl border border-line-subtle p-5" aria-labelledby="boards-shops-title">
        <div>
          <h2 id="boards-shops-title" className="font-serif text-lg font-bold text-heading">
            {b.boardsAndShops}
          </h2>
          <p className="text-xs text-fg-muted">{b.boardsAndShopsHint}</p>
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
                const sees = seesLabel(row.show, row.worldId);
                return [
                  <tr key={row.id} className="border-b border-line-subtle align-middle">
                    <td className="py-3 pr-3">
                      <span className="flex items-center gap-3">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-full border border-line-gold bg-surface-sunken text-gold">
                          <Icon name={row.kind === 'board' ? 'scroll-text' : 'store'} />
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
                        {placePath(graph, row.worldId) ?? b.noPlace}
                      </span>
                    </td>
                    <td className="py-3 pr-3">
                      <SegmentedControl
                        label={`${b.colShow}: ${row.name}`}
                        value={row.show}
                        onChange={(show) => (row.board ? setBoardShow(row.board, show) : row.shop ? setShow(row.shop, show) : undefined)}
                        options={SHOW_RULES.map((value) => ({ value, label: b.show[value] }))}
                        className="!flex-nowrap whitespace-nowrap"
                      />
                    </td>
                    <td className="py-3">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className={`rounded-full px-2 py-0.5 text-2xs font-semibold ${sees === b.seesNobody ? 'text-fg-muted' : 'bg-accent/15 text-accent'}`}>{sees}</span>
                        {row.board && (
                          <ActionMenu
                            label={formatMessage(b.boardActions, { name: row.name })}
                            busy={busy}
                            items={[
                              { id: 'edit', label: b.editBoard, icon: 'pencil', onSelect: () => setDraft(boardDraftOf(row.board)) },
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
                                    run: () => run(() => deleteBoard(props.campaignId, row.board), b.boardDeleted),
                                  }),
                              },
                            ]}
                          />
                        )}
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
