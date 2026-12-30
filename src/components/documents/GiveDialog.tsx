/**
 * Giving a document (DM roles, plan 20261221_plan_next_stage/07, phase 2):
 * the original to one character or party, or a copy to each of several.
 * Nobody is chosen from the start.
 */
import { useState, type ReactNode } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import ComboboxField from '../base/ComboboxField';
import Dialog from '../base/Dialog';
import Icon from '../base/Icon';
import SegmentedControl from '../base/SegmentedControl';
import Toggle from '../base/Toggle';
import CharacterAvatar from '../character/CharacterAvatar';
import ChoiceRow from './ChoiceRow';
import type { CharacterOption, Giving, NamedOption } from './useDocuments';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/documents';
import { isWhole, type OpenDocument } from '../../lib/documents';
import { formatMessage } from '../../lib/ui/format';

interface GiveDialogProps {
  document: OpenDocument;
  dictionary: TranslationDictionary;
  parties: NamedOption[];
  characters: CharacterOption[];
  /** Whether anyone behind an audience key can get it now */
  reachable: (audience: string) => boolean;
  /** Who has it now; '' for nobody */
  holders: string;
  /** Persons of the world that everyone behind these audience keys can read about */
  sendersFor: (targets: readonly string[]) => NamedOption[];
  busy: boolean;
  /** Why nothing can be given now: the characters are not known */
  missing: string | null;
  /** `label` names the receivers for the message */
  onGive: (choice: Giving, label: string) => void;
  onClose: () => void;
}

export default function GiveDialog({ document, dictionary, parties, characters, reachable, holders, sendersFor, busy, missing, onGive, onClose }: GiveDialogProps) {
  const t = dictionary.documents;
  const g = t.giveDialog;
  const [copies, setCopies] = useState(false);
  const [chosen, setTargets] = useState<string[]>([]);
  // Players come and go while the dialog is open
  const targets = chosen.filter(reachable);
  const [chosenSender, setSender] = useState<string | null>(null);
  const senders = targets.length > 0 ? sendersFor(targets) : [];
  // Another receiver may not know the person: then nobody is named
  const sender = senders.find((entry) => entry.id === chosenSender) ?? null;
  const broken = document.seal !== null && !isWhole(document.seal);
  const [sealed, setSealed] = useState(Boolean(document.payload.seal) && !broken);
  // A copy gets wax of its own, whatever happened to the original
  const locked = broken && !copies;
  // Copies start without it: it was allowed for the paper of one character
  const plainLost = copies && document.inside.state === 'open' && (document.inside.row.payload.puzzle?.plainFor.length ?? 0) > 0;
  const name = document.inside.state === 'open' ? document.inside.row.payload.title : t.kinds[document.payload.kind];
  const receivers: { key: string; label: string; hint: string; lead: ReactNode }[] = [
    ...characters.map(({ id, name: label, portrait, art }) => ({ key: `c:${id}`, label, hint: '', lead: <CharacterAvatar portrait={portrait} art={art} size="sm" /> })),
    ...parties.map(({ id, name: party }) => ({ key: `p:${id}`, label: formatMessage(g.storage, { name: party }), hint: g.storageHint, lead: <Icon name="package" /> })),
  ];
  const choose = (key: string) => setTargets((now) => (!copies ? [key] : now.includes(key) ? now.filter((other) => other !== key) : [...now, key]));
  const label = receivers.filter((entry) => targets.includes(entry.key)).map((entry) => entry.label).join(', ');
  // A chest does not fit into the sentence
  const only = targets.length === 1 && targets[0].startsWith('c:');
  return (
    <Dialog
      open
      onClose={onClose}
      title={formatMessage(g.title, { name })}
      description={g.description}
      closeLabel={dictionary.ui.close}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {g.cancel}
          </Button>
          <Button variant="primary" busy={busy} disabled={targets.length === 0 || missing !== null} onClick={() => onGive({ targets, copies, sealed: sealed && !locked, from: sender ? `w:${sender.id}` : null }, label)}>
            {only ? formatMessage(g.submitTo, { name: label }) : g.submit}
          </Button>
        </>
      }
    >
      {receivers.length === 0 || missing ? (
        <p className="text-sm text-fg-muted">{missing ?? g.nobody}</p>
      ) : (
        <div className="space-y-4">
          <SegmentedControl
            label={g.mode}
            value={copies ? 'copies' : 'original'}
            onChange={(mode) => {
              setCopies(mode === 'copies');
              setTargets((now) => now.slice(0, 1));
            }}
            options={[
              { value: 'original', label: g.original },
              { value: 'copies', label: g.copies },
            ]}
          />
          <div role={copies ? 'group' : 'radiogroup'} aria-label={g.who} className="realm-surface realm-list-rule">
            {receivers.map(({ key, label: receiver, hint, lead }) => {
              const nobody = !reachable(key);
              return <ChoiceRow key={key} lead={lead} name={receiver} hint={nobody ? g.unreachable : hint} several={copies} chosen={targets.includes(key)} disabled={nobody} onChoose={() => choose(key)} />;
            })}
          </div>
          {senders.length > 0 && (
            <ComboboxField
              single
              label={g.sender}
              hint={g.senderHint}
              options={senders.map((entry) => ({ value: entry.id, label: entry.name }))}
              value={sender ? [sender.id] : []}
              onChange={(value) => setSender(value[0] ?? null)}
              searchLabel={g.senderSearch}
              placeholder={g.senderSearch}
              clearLabel={t.clearSearch}
              noMatches={g.senderNone}
            />
          )}
          <Toggle label={g.sealed} description={locked ? g.brokenHint : t.seal.hint} checked={sealed && !locked} disabled={locked} onChange={setSealed} />
          {!copies && holders && targets.length > 0 && <Alert>{formatMessage(g.moves, { holders })}</Alert>}
          {plainLost && <Alert>{g.plainLost}</Alert>}
        </div>
      )}
    </Dialog>
  );
}
