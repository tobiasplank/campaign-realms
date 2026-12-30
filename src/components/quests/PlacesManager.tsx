/**
 * DM roles: the notice boards with their show rule (plan
 * 20261219_plan_ui_feedback_round, F3.2). The whereabouts that decide who is
 * at a place are set on the world page and in the cockpit
 * (`WhereaboutsEditor`, plan 20261220_plan_session_and_sheet_polish.md,
 * phase 6). The show rule of a shop is set in the shop editor.
 */
import { Fragment, useMemo, useState } from 'react';
import Button from '../base/Button';
import ActionMenu from '../base/ActionMenu';
import { useConfirmation } from '../base/ConfirmBar';
import PictureRow from '../base/PictureRow';
import SelectField from '../base/SelectField';
import { QuestSign } from './QuestBoards';
import type { NamedOption } from './QuestsApp';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/quests';
import '../../i18n/parts/world';
import type { Identity } from '../../lib/crypto/identity';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { OpenShop } from '../../lib/shops';
import type { QuestRecipients } from '../../lib/quests';
import { boardPlaceOf, hiddenWithoutPlace, shopOfBoard, SHOW_RULES, type ShowRule } from '../../lib/quests/board';
import { placeKeys } from '../../lib/quests/placeKeys';
import BoardForm from './BoardForm';
import { NEW_BOARD, boardDraftOf, boardPlaceLabel, type BoardDraft } from './boardDraft';
import { deleteBoard, saveBoard, type OpenBoard, type Places } from '../../lib/quests/places';
import type { WorldGraph } from '../../lib/world';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import '../../styles/campaign.css';

interface PlacesManagerProps {
  campaignId: string;
  dictionary: TranslationDictionary;
  keys: CampaignKeys;
  identity: Identity;
  graph: WorldGraph | null;
  reloadGraph: () => Promise<void>;
  places: Places;
  /** Shops a board may hang in; null while they are unknown */
  shops: readonly OpenShop[] | null;
  /** The shops module is off */
  shopsOff: boolean;
  recipients: QuestRecipients | null;
  parties: NamedOption[];
  characters: NamedOption[];
  /** Notices per board id */
  noticeCount: (boardId: string) => number;
  onChanged: () => Promise<void>;
  onBack: () => void;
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
      showToast(shopOfBoard(board.id, props.shops ?? []) ? b.shopPlaceRequired : b.placeRequired, 'warning');
      return;
    }
    void run(async () => {
      await saveBoard(props.campaignId, { ...rest, worldId, show }, shopOfBoard(board.id, props.shops ?? []), board, placeKey, recipients, props.keys, props.identity);
    }, b.showSaved);
  };

  const editing = draft !== null;
  const count = props.places.boards.length;
  return (
    <div className="max-w-3xl space-y-5" data-own-head>
      <header className="realm-on-picture space-y-1">
        <Button variant="ghost" size="sm" icon="arrow-left" className="-ml-2" onClick={editing ? () => setDraft(null) : props.onBack}>
          {editing ? b.views.manage : b.back}
        </Button>
        <h1 className="realm-module-header__title">{!editing ? b.views.manage : draft.board ? b.editBoardTitle : b.newBoardTitle}</h1>
        <p>{editing ? b.boardFormIntro : count === 1 ? b.countOne : formatMessage(b.count, { count })}</p>
      </header>
      {editing ? (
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
          shopsOff={props.shopsOff}
          initial={draft}
          onSaved={async () => {
            setDraft(null);
            await props.onChanged();
          }}
          onCancel={() => setDraft(null)}
        />
      ) : (
        <>
          <p>{b.boardsHintDm}</p>
          {!recipients && <p className="text-fg-secondary">{b.noRecipients}</p>}
          {count > 0 && (
            <ul className="realm-surface realm-list-rule realm-picture-rows realm-picture-rows--below">
              {props.places.boards.map((board) => {
                const { name, show } = board.payload;
                const notices = props.noticeCount(board.id);
                const place = boardPlaceLabel(graph, board, props.shops ?? [], dictionary.world.unknown) ?? b.noPlace;
                return (
                  <Fragment key={board.id}>
                    <PictureRow
                      picture={<QuestSign icon="scroll-text" />}
                      name={name}
                      detail={[place, notices === 1 ? b.noticesOne : formatMessage(b.notices, { count: notices }), formatMessage(b.sees, { names: seesLabel(board, boardPlaceOf(board, props.shops ?? [])) })].join(', ')}
                      end={
                        <span className="flex items-center gap-1 max-sm:flex-1 max-sm:justify-between max-sm:pl-14">
                          <SelectField
                            label={formatMessage(b.showOf, { name })}
                            hideLabel
                            value={show}
                            onChange={(next) => setBoardShow(board, next)}
                            options={SHOW_RULES.map((value) => ({ value, label: b.show[value] }))}
                          />
                          <ActionMenu
                            label={formatMessage(b.boardActions, { name })}
                            busy={busy}
                            items={[
                              { id: 'edit', label: b.editBoard, icon: 'pencil', onSelect: () => setDraft(boardDraftOf(board, props.shops)) },
                              {
                                id: 'delete',
                                label: b.deleteBoard,
                                icon: 'trash',
                                tone: 'danger',
                                onSelect: () =>
                                  confirmation.ask({
                                    key: board.id,
                                    text: formatMessage(b.deleteBoardQuestion, { name }),
                                    label: b.deleteBoard,
                                    run: () => run(() => deleteBoard(props.campaignId, board, props.shops ?? [], props.keys, props.identity), b.boardDeleted),
                                  }),
                              },
                            ]}
                          />
                        </span>
                      }
                    />
                    {confirmation.bar(board.id) && <li>{confirmation.bar(board.id)}</li>}
                  </Fragment>
                );
              })}
            </ul>
          )}
          <Button variant="primary" onClick={() => setDraft(NEW_BOARD)} disabled={!recipients} className="max-sm:w-full">
            {b.addBoard}
          </Button>
        </>
      )}
    </div>
  );
}
