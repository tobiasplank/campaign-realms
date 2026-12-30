/**
 * What a player can do with a paper they hold (plan
 * 20261221_plan_next_stage/07, phase 3): share it with a party, give it to a
 * character or burn it, and take it out of a party's chest. The same on the documents page, on the character
 * sheet and at the chest itself. While a paper lies in a chest it can only
 * be taken: several people hold it.
 */
import { useState, type ReactNode } from 'react';
import type { ActionMenuItem } from '../base/ActionMenu';
import type { IconName } from '../base/Icon';
import { later } from '../base/Later';
import type { PassTarget } from './PassDialog';
import type { DocumentsState } from './useDocuments';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/codex';
import '../../i18n/parts/documents';
import { isWhole, type OpenDocument } from '../../lib/documents';
import { receiversOf } from '../../lib/documents/pass';
import { memberStep, npcSender, ownerOf } from '../../lib/documents/place';
import { holdersOf } from '../../lib/documents/view';
import { matchesKind, type WorldGraph } from '../../lib/world';
import { compareLabels } from '../../lib/ui/collate';
import { formatMessage } from '../../lib/ui/format';

const PassDialog = later(() => import('./PassDialog'));

/** Something that ends the paper for the reader; asked first */
export interface PaperEnding {
  id: 'delete' | 'burn';
  label: string;
  icon: IconName;
  question: string;
  run: () => Promise<void>;
}

export interface PaperActions {
  main?: { label: string; icon: IconName; onSelect: () => void; /** What it means */ hint?: string };
  /** Lays it into the chest of the reader's party, where everyone reads it */
  share?: { label: string; hint?: string; onSelect: () => void };
  menu: ActionMenuItem[];
  /** Where it lies, when that matters for what can be done with it */
  hint?: string;
  /** Who gave it to the reader, or put it into the chest */
  origin?: string;
  ending?: PaperEnding;
}

const NONE: PaperActions = { menu: [] };

interface Input {
  state: DocumentsState;
  dictionary: TranslationDictionary;
  lang: string;
  isDm: boolean;
  userId: string;
  /** The world as the reader knows it: its persons can get a paper too */
  graph: WorldGraph | null;
  /** The paper left the reader's hands */
  onGone: () => void;
}

export function useHandover({ state, dictionary, lang, isDm, userId, graph, onGone }: Input): { actionsOf: (document: OpenDocument) => PaperActions; nameOf: (document: OpenDocument) => string; dialog: ReactNode } {
  const t = dictionary.documents;
  const { names, ownCharacterIds, recipients, playersMissing } = state;
  const [passing, setPassing] = useState<string | null>(null);
  const unknown = dictionary.codex.audience.unknown;
  const characterName = (id: string) => names.characters.get(id) ?? unknown;
  const chestName = (id: string) => formatMessage(t.giveDialog.storage, { name: names.parties.get(id) ?? unknown });
  const nameOf = (document: OpenDocument) => (document.inside.state === 'open' ? document.inside.row.payload.title : document.payload.cover || t.kinds[document.payload.kind]);
  const several = ownCharacterIds.length > 1;
  /** The reader's character that carries it; one of them for papers nobody has moved yet */
  const carrierOf = (document: OpenDocument): string | null => (recipients ? (holdersOf(document, recipients).characters.find((id) => ownCharacterIds.includes(id)) ?? null) : null);

  /** Parties the reader is in, whose chests can take a paper now */
  const parties = recipients ? [...new Set(recipients.memberships.filter((row) => row.status === 'active' && ownerOf(row.characterId, recipients) === userId).map((row) => row.partyId))] : [];
  /** The chest is how a party shares a paper; its name only where there are several */
  const shareLabel = (id: string) => (parties.length > 1 ? formatMessage(t.pass.shareNamed, { name: names.parties.get(id) ?? unknown }) : t.pass.share);

  /** The person comes from the server; their character only where it is one of theirs */
  const originOf = (document: OpenDocument): string | undefined => {
    const sender = isDm ? null : npcSender(document.place);
    // Somebody the reader can't read about (any more) is not mentioned at all
    const senderName = sender && graph?.byId.get(sender)?.payload.title;
    if (senderName) return formatMessage(t.pass.from, { name: senderName });
    const last = recipients && !isDm ? memberStep(document.place, document.step, recipients) : null;
    if (!last?.by || last.by === userId || (last.step !== 'given' && last.step !== 'stored')) return undefined;
    const name = last.from?.startsWith('c:') ? characterName(last.from.slice(2)) : state.personName(last.by);
    return formatMessage(last.step === 'stored' ? t.pass.sharedBy : t.pass.from, { name });
  };

  const actionsOf = (document: OpenDocument): PaperActions => {
    const origin = originOf(document);
    return { ...stepsOf(document), ...(origin ? { origin } : {}) };
  };

  const stepsOf = (document: OpenDocument): PaperActions => {
    if (playersMissing) return { menu: [], hint: playersMissing };
    const movable = document.inside.state === 'open' || (document.inside.state === 'sealed' && document.sealedKey !== null);
    if (isDm || !recipients || !movable) return NONE;
    const [party] = holdersOf(document, recipients).parties;
    if (party) {
      const inParty = new Set(recipients.memberships.filter((row) => row.partyId === party && row.status === 'active').map((row) => row.characterId));
      const [first, ...others] = ownCharacterIds.filter((id) => inParty.has(id));
      if (!first) return NONE;
      const take = (id: string) => () => void state.pass(document, { from: `p:${party}`, to: `c:${id}` }, several ? formatMessage(t.pass.takenNamed, { name: characterName(id) }) : t.pass.taken);
      const label = (id: string) => (several ? formatMessage(t.pass.takeAs, { name: characterName(id) }) : t.pass.take);
      return {
        main: { label: label(first), icon: 'hand-coins', onSelect: take(first) },
        menu: others.map((id) => ({ id: `take:${id}`, label: label(id), icon: 'hand-coins', onSelect: take(id) })),
        hint: formatMessage(t.pass.inChest, { name: names.parties.get(party) ?? unknown }),
      };
    }
    const carrier = carrierOf(document);
    // A letter nobody else has had yet can be deleted for good instead
    const own = document.record.creatorId === userId && !document.step;
    const name = nameOf(document);
    const [share, ...others] = parties
      .filter((id) => receiversOf(`p:${id}`, recipients) !== null)
      .map((id) => ({ id: `share:${id}`, label: shareLabel(id), hint: formatMessage(t.pass.shareHint, { name: names.parties.get(id) ?? unknown }), onSelect: () => void state.pass(document, { from: carrier && `c:${carrier}`, to: `p:${id}` }, formatMessage(t.pass.shared, { name: chestName(id) })) }));
    return {
      main: { label: t.pass.give, hint: t.pass.giveHint, icon: 'hand-coins', onSelect: () => setPassing(document.id) },
      ...(share ? { share } : {}),
      menu: others.map((entry) => ({ ...entry, icon: 'users' })),
      ...(own
        ? {}
        : {
            ending: {
              id: 'burn',
              label: t.pass.burn,
              icon: 'flame',
              question: several && carrier ? formatMessage(t.pass.burnQuestionNamed, { name, character: characterName(carrier) }) : formatMessage(t.pass.burnQuestion, { name }),
              run: async () => {
                if (await state.pass(document, { from: carrier && `c:${carrier}`, to: null }, t.pass.burnt)) onGone();
              },
            },
          }),
    };
  };

  const document = state.documents?.find((entry) => entry.id === passing);
  if (!document || !recipients) return { actionsOf, nameOf, dialog: null };
  const carrier = carrierOf(document);
  const characters = recipients.characters
    .filter((entry) => entry.characterId !== carrier)
    .map(({ characterId: id }): PassTarget => {
      const closed = receiversOf(`c:${id}`, recipients) === null ? t.passDialog.blocked : null;
      return { key: `c:${id}`, name: characterName(id), blocked: names.characters.has(id) ? closed : t.passDialog.unnamed, face: { portrait: null, ...state.characters.find((entry) => entry.id === id) } };
    })
    .sort((a, b) => compareLabels(a.name, b.name, lang));
  // Only entries the reader can open are in their graph: nobody hidden is offered, and the search doesn't know them either
  const npcs = (graph?.nodes ?? []).filter((node) => matchesKind(node.payload.type, 'person')).map((node): PassTarget => ({ key: `w:${node.id}`, name: node.payload.title, blocked: null }));
  return {
    actionsOf,
    nameOf,
    dialog: (
      <PassDialog
        name={nameOf(document)}
        carrier={several && carrier ? characterName(carrier) : null}
        sealed={isWhole(document.seal)}
        characters={characters}
        npcs={npcs}
        dictionary={dictionary}
        busy={state.busy}
        onPass={async (chosen) => {
          if (!(await state.pass(document, { from: carrier && `c:${carrier}`, to: chosen.key }, formatMessage(t.pass.given, { name: chosen.name })))) return;
          setPassing(null);
          if (!ownCharacterIds.includes(chosen.key.slice(2))) onGone();
        }}
        onClose={() => setPassing(null)}
      />
    ),
  };
}
