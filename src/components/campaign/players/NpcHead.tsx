/**
 * The head of an NPC's page: the same frame as a character's, with the
 * picture and the name changed right there (plan
 * 20261229_plan_npc_like_characters.md, phase 2). The one who leads the NPC
 * for a DM role sees it without the buttons.
 */
import { useState, type ReactNode } from 'react';
import ActionMenu from '../../base/ActionMenu';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import ConfirmButton from '../../base/ConfirmButton';
import Icon from '../../base/Icon';
import TextField from '../../base/TextField';
import { CharacterHeader } from '../../character/CharacterHeader';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/npcs';
import '../../../i18n/parts/npcPage';
import { NpcProfileChanged } from '../../../lib/npcs/profileStore';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';

export interface NpcNames {
  name: string;
  role: string;
}

/** What DM roles do with an NPC; null for everyone else */
export interface NpcActions {
  revealed: boolean;
  /** The editor of its values; null while it has none */
  editHref: string | null;
  /** It has values, but they can't be read here */
  unread: boolean;
  onValues: () => void;
  /** Null while nobody knows a creature its values come from */
  onCompare: (() => void) | null;
  onReveal: () => Promise<void>;
  onAssign: () => void;
  onDelete: () => Promise<void>;
  onRename: (shown: NpcNames, typed: NpcNames) => Promise<void>;
}

export default function NpcHead({
  names,
  values,
  portrait,
  leading,
  actions,
  vitals,
  conditions,
  dictionary,
}: {
  names: NpcNames;
  /** The stat block's name, or species, class and level */
  values: string;
  portrait: ReactNode;
  /** The reader is the member who leads the NPC */
  leading: boolean;
  actions: NpcActions | null;
  vitals?: ReactNode;
  conditions?: ReactNode;
  dictionary: TranslationDictionary;
}) {
  const t = dictionary.npcs;
  const p = dictionary.npcPage;
  const name = names.name || t.unnamed;
  const [renaming, setRenaming] = useState(false);
  const [busy, setBusy] = useState(false);
  const reveal = async () => {
    setBusy(true);
    await actions?.onReveal();
    setBusy(false);
  };
  return (
    <CharacterHeader
      portrait={portrait}
      name={name}
      nameAction={
        actions && (
          <button type="button" className="ml-2 inline-grid h-7 w-7 place-items-center rounded align-middle text-base text-fg-muted hover:text-accent" aria-label={p.rename} title={p.rename} onClick={() => setRenaming(true)}>
            <Icon name="pencil" />
          </button>
        )
      }
      naming={actions && renaming ? <NameFields names={names} onRename={actions.onRename} onClose={() => setRenaming(false)} dictionary={dictionary} /> : undefined}
      subtitle={[names.role, values].filter(Boolean).join(' · ')}
      vitals={vitals}
      conditions={conditions}
      actions={
        actions && (
          <>
            {actions.editHref ? (
              <a className="realm-btn realm-btn--secondary realm-btn--sm justify-center" href={actions.editHref}>
                <Icon name="pencil" />
                {p.edit}
              </a>
            ) : actions.unread ? null : (
              <Button variant="secondary" size="sm" icon="plus" aria-haspopup="dialog" onClick={actions.onValues}>
                {p.giveValues}
              </Button>
            )}
            <Button variant="secondary" size="sm" icon={actions.revealed ? 'eye-off' : 'eye'} busy={busy} onClick={() => void reveal()}>
              {actions.revealed ? t.hide : t.reveal}
            </Button>
            <Button variant="secondary" size="sm" icon="user-plus" aria-haspopup="dialog" onClick={actions.onAssign}>
              {t.assign}
            </Button>
            <ConfirmButton variant="secondary" tone="danger-hover" size="sm" icon="trash" confirmLabel={t.deleteConfirm} onConfirm={actions.onDelete}>
              {t.delete}
            </ConfirmButton>
            {(actions.editHref || actions.unread) && <ActionMenu label={formatMessage(p.more, { name })} items={[...(actions.onCompare ? [{ id: 'compare', label: p.templateMenu, icon: 'scroll-text' as const, onSelect: actions.onCompare }] : []), { id: 'values', label: p.otherValues, icon: 'swap', onSelect: actions.onValues }]} />}
          </>
        )
      }
    >
      {actions && !actions.revealed && (
        <p className="flex items-center justify-center gap-1.5 pt-1 text-xs text-fg-muted sm:justify-start">
          <Icon name="eye-off" />
          {p.hiddenLine}
        </p>
      )}
      {leading && <p className="pt-1 text-xs text-fg-muted">{formatMessage(p.leading, { name })}</p>}
    </CharacterHeader>
  );
}

/** `names` as they were when the fields opened: what someone else changes meanwhile is not written over */
function NameFields({ names, onRename, onClose, dictionary }: { names: NpcNames; onRename: NpcActions['onRename']; onClose: () => void; dictionary: TranslationDictionary }) {
  const t = dictionary.npcs;
  const [shown] = useState(names);
  const [name, setName] = useState(names.name);
  const [role, setRole] = useState(names.role);
  const [busy, setBusy] = useState(false);
  const [changed, setChanged] = useState(false);
  const save = async () => {
    setBusy(true);
    setChanged(false);
    try {
      await onRename(shown, { name, role });
      onClose();
    } catch (err) {
      console.error('[npc] Renaming failed:', err instanceof Error ? err.name : 'unknown');
      if (err instanceof NpcProfileChanged) setChanged(true);
      else showToast(t.failedAction, 'danger');
      setBusy(false);
    }
  };
  return (
    <form
      className="space-y-3 text-left"
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim()) void save();
      }}
    >
      <TextField label={t.name} value={name} onChange={setName} required maxLength={80} />
      <TextField label={t.role} value={role} onChange={setRole} hint={t.roleHint} maxLength={80} />
      {changed && <Alert tone="warning">{dictionary.npcPage.fieldChanged}</Alert>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" size="sm" icon="check" busy={busy} disabled={!name.trim()}>
          {dictionary.npcPage.saveName}
        </Button>
        <Button variant="ghost" size="sm" disabled={busy} onClick={onClose}>
          {t.cancel}
        </Button>
      </div>
    </form>
  );
}
