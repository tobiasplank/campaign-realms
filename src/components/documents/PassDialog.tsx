/**
 * Passing a document on (plan 20261221_plan_next_stage/07, phase 3): to a
 * character of one of the reader's parties, to another character of their
 * own, or into the chest of a party. It arrives at once, nobody has to
 * accept it.
 */
import { useState } from 'react';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import Icon, { type IconName } from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/documents';
import { formatMessage } from '../../lib/ui/format';

export interface PassTarget {
  /** `c:<character>` or `p:<party>` */
  key: string;
  name: string;
  /** What choosing it means, when that says more than the name */
  label?: string;
  /** No key of whoever would get it can be used right now */
  blocked: boolean;
}

interface PassDialogProps {
  /** Title of the paper, or what stands outside while it is sealed */
  name: string;
  /** The reader's character that has it; null when they have only one */
  carrier: string | null;
  sealed: boolean;
  targets: PassTarget[];
  dictionary: TranslationDictionary;
  busy: boolean;
  onPass: (target: PassTarget) => void;
  onClose: () => void;
}

export default function PassDialog({ name, carrier, sealed, targets, dictionary, busy, onPass, onClose }: PassDialogProps) {
  const t = dictionary.documents.passDialog;
  const [chosen, setChosen] = useState<string | null>(null);
  const target = targets.find((entry) => entry.key === chosen && !entry.blocked);
  const isChest = (key: string) => key.startsWith('p:');
  return (
    <Dialog
      open
      onClose={onClose}
      title={formatMessage(t.title, { name })}
      description={carrier ? formatMessage(t.descriptionNamed, { name: carrier }) : t.description}
      closeLabel={dictionary.ui.close}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t.cancel}
          </Button>
          <Button variant="primary" icon="hand-coins" busy={busy} disabled={!target} onClick={() => target && onPass(target)}>
            {t.submit}
          </Button>
        </>
      }
    >
      {targets.length === 0 ? (
        <p className="text-sm text-fg-muted">{t.nobody}</p>
      ) : (
        <div className="space-y-4">
          <div className="space-y-2" role="group" aria-label={t.receivers}>
            {targets.map((entry) => {
              const on = target?.key === entry.key;
              const icon: IconName = isChest(entry.key) ? 'users' : 'user';
              const hint = entry.blocked ? t.blocked : isChest(entry.key) ? formatMessage(t.chestHint, { name: entry.name }) : '';
              return (
                <button key={entry.key} type="button" aria-pressed={on} disabled={entry.blocked} onClick={() => setChosen(on ? null : entry.key)} className="realm-docs-receiver flex w-full items-center gap-3 rounded-lg border border-line-subtle bg-surface p-3 text-left">
                  <Icon name={icon} className="shrink-0 text-accent" />
                  <span className="min-w-0 flex-1">
                    <span className={`block text-sm font-semibold wrap-anywhere ${entry.blocked ? 'text-fg-muted' : 'text-fg'}`}>{entry.label ?? entry.name}</span>
                    {hint && <span className="block text-2xs text-fg-muted">{hint}</span>}
                  </span>
                  {on && <Icon name="check-circle" className="shrink-0 text-accent" />}
                </button>
              );
            })}
          </div>
          {target && (
            <p className="text-sm text-fg-secondary" aria-live="polite">
              {[sealed && t.sealed, isChest(target.key) ? t.intoChest : formatMessage(t.arrives, { name: target.name })].filter(Boolean).join(' ')}
            </p>
          )}
        </div>
      )}
    </Dialog>
  );
}
