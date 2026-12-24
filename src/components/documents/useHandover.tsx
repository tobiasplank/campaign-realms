/**
 * What a player can do with a paper they hold (plan
 * 20261221_plan_next_stage/07, phase 3): pass it on or burn it, and take it
 * out of a party's chest. The same on the documents page, on the character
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
import { ownerOf } from '../../lib/documents/place';
import { holdersOf } from '../../lib/documents/view';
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
  main?: { label: string; icon: IconName; onSelect: () => void };
  menu: ActionMenuItem[];
  /** Where it lies, when that matters for what can be done with it */
  hint?: string;
  ending?: PaperEnding;
}

const NONE: PaperActions = { menu: [] };

interface Input {
  state: DocumentsState;
  dictionary: TranslationDictionary;
  lang: string;
  isDm: boolean;
  userId: string;
  /** The paper left the reader's hands */
  onGone: () => void;
}

export function useHandover({ state, dictionary, lang, isDm, userId, onGone }: Input): { actionsOf: (document: OpenDocument) => PaperActions; dialog: ReactNode } {
  const t = dictionary.documents;
  const { names, ownCharacterIds, recipients } = state;
  const [passing, setPassing] = useState<string | null>(null);
  const unknown = dictionary.codex.audience.unknown;
  const characterName = (id: string) => names.characters.get(id) ?? unknown;
  const chestName = (id: string) => formatMessage(t.giveDialog.storage, { name: names.parties.get(id) ?? unknown });
  const nameOf = (document: OpenDocument) => (document.inside.state === 'open' ? document.inside.row.payload.title : document.payload.cover || t.kinds[document.payload.kind]);
  const several = ownCharacterIds.length > 1;
  /** The reader's character that carries it; one of them for papers nobody has moved yet */
  const carrierOf = (document: OpenDocument): string | null => (recipients ? (holdersOf(document, recipients).characters.find((id) => ownCharacterIds.includes(id)) ?? null) : null);

  const actionsOf = (document: OpenDocument): PaperActions => {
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
    return {
      main: { label: t.pass.on, icon: 'hand-coins', onSelect: () => setPassing(document.id) },
      menu: [],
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
  if (!document || !recipients) return { actionsOf, dialog: null };
  const carrier = carrierOf(document);
  const target = (key: string, name: string): PassTarget => ({ key, name, blocked: receiversOf(key, recipients) === null });
  const byName = (a: PassTarget, b: PassTarget) => compareLabels(a.name, b.name, lang);
  const parties = [...new Set(recipients.memberships.filter((row) => row.status === 'active' && ownerOf(row.characterId, recipients) === userId).map((row) => row.partyId))];
  const targets = [
    ...recipients.characters.filter((entry) => entry.characterId !== carrier).map((entry) => target(`c:${entry.characterId}`, characterName(entry.characterId))).sort(byName),
    ...parties.map((id) => target(`p:${id}`, chestName(id))).sort(byName),
  ];
  return {
    actionsOf,
    dialog: (
      <PassDialog
        name={nameOf(document)}
        carrier={several && carrier ? characterName(carrier) : null}
        sealed={isWhole(document.seal)}
        targets={targets}
        dictionary={dictionary}
        busy={state.busy}
        onPass={async (chosen) => {
          if (!(await state.pass(document, { from: carrier && `c:${carrier}`, to: chosen.key }, formatMessage(t.pass.given, { name: chosen.name })))) return;
          setPassing(null);
          // A chest of the reader's own party keeps it in sight
          if (chosen.key.startsWith('c:') && !ownCharacterIds.includes(chosen.key.slice(2))) onGone();
        }}
        onClose={() => setPassing(null)}
      />
    ),
  };
}
