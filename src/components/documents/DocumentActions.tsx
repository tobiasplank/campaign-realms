/**
 * What can be done with a paper, said by the app beside it and not written on
 * it (plan 20261230_plan_redesign_foundation.md): rows below an open paper,
 * one line below the paper that lies beside the list. What ends a paper asks
 * first.
 */
import { useState, type ReactNode } from 'react';
import ActionMenu from '../base/ActionMenu';
import Button from '../base/Button';
import ConfirmBar from '../base/ConfirmBar';
import Icon, { type IconName } from '../base/Icon';
import type { PaperActions, PaperEnding } from './useHandover';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/documents';
import { formatMessage } from '../../lib/ui/format';

interface DocumentActionsProps extends Pick<PaperActions, 'main' | 'share' | 'menu' | 'ending'> {
  name: string;
  dictionary: TranslationDictionary;
  busy: boolean;
}

const askEnding = (name: string, ending: PaperEnding) => ({ key: name, text: ending.question, label: ending.label, run: ending.run });

function Row({ icon, label, hint, busy, onSelect }: { icon: IconName; label: string; hint?: string; busy: boolean; onSelect?: () => void }) {
  return (
    <li>
      <button type="button" className="realm-docs-act" disabled={busy} onClick={onSelect}>
        <Icon name={icon} />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{label}</span>
          {hint && <span className="block text-2xs text-fg-secondary">{hint}</span>}
        </span>
        <Icon name="chevron-right" />
      </button>
    </li>
  );
}

export function ActionRows({ name, dictionary, busy, main, share, menu, ending }: DocumentActionsProps) {
  const [asking, setAsking] = useState(false);
  if (asking && ending) return <ConfirmBar confirm={askEnding(name, ending)} cancel={dictionary.documents.giveDialog.cancel} onClose={() => setAsking(false)} />;
  return (
    <>
      {(main || share || menu.length > 0) && (
        <ul className="realm-surface realm-list-rule px-4">
          {main && <Row {...main} busy={busy} />}
          {share && <Row {...share} icon="package" busy={busy} />}
          {menu.map(({ id, label, icon, hint, onSelect }) => (
            <Row key={id} icon={icon ?? 'more'} label={label} hint={hint} busy={busy} onSelect={onSelect} />
          ))}
        </ul>
      )}
      {ending && (
        <Button variant="danger" className="justify-self-center" disabled={busy} onClick={() => setAsking(true)}>
          {ending.label}
        </Button>
      )}
    </>
  );
}

/** `children` stand first, e.g. the way to the large paper */
export function ActionLine({ name, dictionary, busy, main, share, menu, ending, children }: DocumentActionsProps & { children?: ReactNode }) {
  const t = dictionary.documents;
  const [asking, setAsking] = useState(false);
  const edit = menu.find(({ id }) => id === 'edit');
  const items = [...(share ? [{ id: 'share', label: share.label, icon: 'package' as const, onSelect: share.onSelect }] : []), ...menu.filter((item) => item !== edit), ...(ending ? [{ id: ending.id, label: ending.label, icon: ending.icon, tone: 'danger' as const, separated: true, onSelect: () => setAsking(true) }] : [])];
  if (asking && ending) return <ConfirmBar confirm={askEnding(name, ending)} cancel={t.giveDialog.cancel} onClose={() => setAsking(false)} />;
  return (
    <div className="realm-docs-line-acts">
      {children}
      {main && (
        <Button variant="ghost" size="sm" icon={main.icon} disabled={busy} onClick={main.onSelect}>
          {main.label}
        </Button>
      )}
      {edit && (
        <Button variant="ghost" size="sm" icon={edit.icon} disabled={busy} onClick={edit.onSelect}>
          {edit.label}
        </Button>
      )}
      {items.length > 0 && <ActionMenu label={formatMessage(t.actions.more, { name })} items={items} disabled={busy} />}
    </div>
  );
}
