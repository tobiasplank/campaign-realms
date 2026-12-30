/**
 * The head of an NPC's page: the same frame as a character's, with the
 * picture and the name changed right there (plan
 * 20261229_plan_npc_like_characters.md, phase 2). The one who leads the NPC
 * for a DM role sees it without the buttons.
 */
import { useState, type ReactNode } from 'react';
import ActionMenu, { type ActionMenuItem } from '../../base/ActionMenu';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import { useConfirmation } from '../../base/ConfirmBar';
import Icon from '../../base/Icon';
import TextField from '../../base/TextField';
import { CharacterHeader, type HeadParts } from '../../character/CharacterHeader';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/npcs';
import '../../../i18n/parts/npcPage';
import { NpcProfileChanged } from '../../../lib/npcs/profileStore';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import '../../../styles/sheet.css';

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
  about,
  portrait,
  leading,
  actions,
  parts,
  dictionary,
}: {
  names: NpcNames;
  /** The stat block's name, or species, class and level */
  about: string;
  portrait: ReactNode;
  /** The reader is the member who leads the NPC */
  leading: boolean;
  actions: NpcActions | null;
  parts: HeadParts;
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
  const confirmation = useConfirmation(dictionary.ui.cancel);
  const menu = ({ editHref, unread, onCompare, onValues, onDelete }: NpcActions): ActionMenuItem[] => {
    const values: ActionMenuItem[] = editHref || unread ? [...(onCompare ? [{ id: 'compare', label: p.templateMenu, icon: 'scroll-text' as const, onSelect: onCompare }] : []), { id: 'values', label: p.otherValues, icon: 'swap', onSelect: onValues }] : [];
    return [...values, { id: 'delete', label: t.delete, icon: 'trash', tone: 'danger', separated: values.length > 0, onSelect: () => confirmation.ask({ key: 'delete', text: t.deleteConfirm, label: t.delete, run: onDelete }) }];
  };
  return (
    <CharacterHeader
      portrait={portrait}
      name={name}
      nameAction={
        actions && (
          <button type="button" className="ml-2 inline-grid size-7 place-items-center rounded align-middle text-base text-fg-muted hover:text-accent" aria-label={p.rename} title={p.rename} onClick={() => setRenaming(true)}>
            <Icon name="pencil" />
          </button>
        )
      }
      naming={actions && renaming ? <NameFields names={names} onRename={actions.onRename} onClose={() => setRenaming(false)} dictionary={dictionary} /> : undefined}
      subtitle={[names.role, about].filter(Boolean).join(', ')}
      parts={parts}
      dictionary={dictionary}
      actions={
        actions && (
          <>
            {actions.editHref ? (
              <a className="realm-btn realm-btn--secondary realm-btn--sm realm-sheet-head__whole" href={actions.editHref}>
                <Icon name="pencil" />
                {p.edit}
              </a>
            ) : actions.unread ? null : (
              <Button variant="secondary" size="sm" className="realm-sheet-head__whole" icon="plus" aria-haspopup="dialog" onClick={actions.onValues}>
                {p.giveValues}
              </Button>
            )}
            <Button variant="secondary" size="sm" className="realm-sheet-head__whole" icon={actions.revealed ? 'eye-off' : 'eye'} busy={busy} onClick={() => void reveal()}>
              {actions.revealed ? t.hide : t.reveal}
            </Button>
            <Button variant="secondary" size="sm" className="realm-sheet-head__whole" icon="user-plus" aria-haspopup="dialog" onClick={actions.onAssign}>
              {t.assign}
            </Button>
            <div className="realm-sheet-head__menu">
              <ActionMenu label={formatMessage(p.more, { name })} items={menu(actions)} />
            </div>
            {confirmation.bar('delete')}
          </>
        )
      }
    >
      {actions && !actions.revealed && (
        <p className="flex items-center gap-1.5 text-xs text-fg-muted">
          <Icon name="eye-off" />
          {p.hiddenLine}
        </p>
      )}
      {leading && <p className="text-xs text-fg-muted">{formatMessage(p.leading, { name })}</p>}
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
