/**
 * Giving a document (DM roles, plan 20261221_plan_next_stage/07, phase 2):
 * the original to one character or party, or a copy to each of several.
 * Nobody is chosen from the start.
 */
import { useState } from 'react';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import Dialog from '../base/Dialog';
import Icon, { type IconName } from '../base/Icon';
import SegmentedControl from '../base/SegmentedControl';
import type { Giving, NamedOption } from './useDocuments';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/documents';
import { isWhole, type OpenDocument } from '../../lib/documents';
import { formatMessage } from '../../lib/ui/format';

interface GiveDialogProps {
  document: OpenDocument;
  dictionary: TranslationDictionary;
  parties: NamedOption[];
  characters: NamedOption[];
  /** Whether anyone behind an audience key can get it now */
  reachable: (audience: string) => boolean;
  /** Who has it now; '' for nobody */
  holders: string;
  busy: boolean;
  /** `label` names the receivers for the message */
  onGive: (choice: Giving, label: string) => void;
  onClose: () => void;
}

export default function GiveDialog({ document, dictionary, parties, characters, reachable, holders, busy, onGive, onClose }: GiveDialogProps) {
  const t = dictionary.documents;
  const g = t.giveDialog;
  const [copies, setCopies] = useState(false);
  const [chosen, setTargets] = useState<string[]>([]);
  // Players come and go while the dialog is open
  const targets = chosen.filter(reachable);
  const broken = document.seal !== null && !isWhole(document.seal);
  const [sealed, setSealed] = useState(Boolean(document.payload.seal) && !broken);
  // A copy gets wax of its own, whatever happened to the original
  const locked = broken && !copies;
  const name = document.inside.state === 'open' ? document.inside.row.payload.title : t.kinds[document.payload.kind];
  const options: { title: string; entries: { key: string; label: string; hint: string; icon: IconName }[] }[] = [
    { title: g.characters, entries: characters.map(({ id, name: label }) => ({ key: `c:${id}`, label, hint: '', icon: 'user' })) },
    { title: g.parties, entries: parties.map(({ id, name: party }) => ({ key: `p:${id}`, label: formatMessage(g.storage, { name: party }), hint: g.storageHint, icon: 'package' })) },
  ];
  const groups = options.filter((group) => group.entries.length > 0);
  const toggle = (key: string) => setTargets((now) => (copies ? (now.includes(key) ? now.filter((other) => other !== key) : [...now, key]) : now[0] === key ? [] : [key]));
  const label = options.flatMap((group) => group.entries).filter((entry) => targets.includes(entry.key)).map((entry) => entry.label).join(', ');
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
          <Button variant="primary" icon="hand-coins" busy={busy} disabled={targets.length === 0} onClick={() => onGive({ targets, copies, sealed: sealed && !locked }, label)}>
            {g.submit}
          </Button>
        </>
      }
    >
      {groups.length === 0 ? (
        <p className="text-sm text-fg-muted">{g.nobody}</p>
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
          {groups.map((group) => (
            <section key={group.title} className="space-y-2" aria-label={group.title}>
              <h3 className="text-xs font-medium text-fg-secondary">{group.title}</h3>
              {group.entries.map((entry) => {
                const on = targets.includes(entry.key);
                const nobody = !reachable(entry.key);
                const hint = nobody ? g.unreachable : entry.hint;
                return (
                  <button key={entry.key} type="button" aria-pressed={on} disabled={nobody} onClick={() => toggle(entry.key)} className={`flex w-full items-center gap-3 rounded-lg border p-3 text-left ${on ? 'border-line-strong bg-surface-hover' : 'border-line-subtle bg-surface enabled:hover:bg-surface-hover'}`}>
                    <Icon name={entry.icon} className="shrink-0 text-accent" />
                    <span className="min-w-0 flex-1">
                      <span className={`block text-sm font-semibold wrap-anywhere ${nobody ? 'text-fg-muted' : 'text-fg'}`}>{entry.label}</span>
                      {hint && <span className="block text-2xs text-fg-muted">{hint}</span>}
                    </span>
                    {on && <Icon name="check-circle" className="shrink-0 text-accent" />}
                  </button>
                );
              })}
            </section>
          ))}
          <Checkbox label={g.sealed} description={locked ? g.brokenHint : t.seal.hint} checked={sealed && !locked} disabled={locked} onChange={setSealed} />
          {!copies && holders && targets.length > 0 && <p className="text-xs text-fg-secondary">{formatMessage(g.moves, { holders })}</p>}
        </div>
      )}
    </Dialog>
  );
}
