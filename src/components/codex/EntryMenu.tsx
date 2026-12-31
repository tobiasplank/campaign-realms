/**
 * Three-dot menu of a wiki entry (list rows and the entry page): open, edit
 * and, for DM roles, delete with its comments after a confirmation below
 * the row. Follow-up to plan 20261219_plan_ui_feedback_round.md (P8).
 */
import { useState, type ReactNode } from 'react';
import ActionMenu, { type ActionMenuItem } from '../base/ActionMenu';
import ConfirmBar, { type Confirmation } from '../base/ConfirmBar';
import { formatMessage } from '../../lib/ui/format';
import type { WikiItem } from '../../lib/wiki/graph';
import type { CodexLabels, CodexRoute } from './shared';

export interface EntryActions {
  /** DM roles, and players with write rights for the entry */
  canEdit: (item: WikiItem) => boolean;
  /** DM roles: deletes the entry with its comments and secret passages */
  onDelete?: (item: WikiItem) => Promise<void>;
  /** It has an entry in the world: `onDelete` asks itself what goes */
  paired: (item: WikiItem) => boolean;
}

/** The menu and, while a deletion waits for its answer, the bar below */
export function useEntryMenu(item: WikiItem | undefined, t: CodexLabels, navigate: (route: CodexRoute) => void, actions: EntryActions | undefined, opened = false): { menu: ReactNode; bar: ReactNode } {
  const [confirm, setConfirm] = useState<Confirmation | null>(null);
  const [busy, setBusy] = useState(false);
  if (!item || !actions) return { menu: null, bar: null };
  const items: ActionMenuItem[] = [];
  if (!opened) items.push({ id: 'open', label: t.entry.open, icon: 'eye', onSelect: () => navigate({ page: 'entry', code: item.code }) });
  if (actions.canEdit(item)) items.push({ id: 'edit', label: t.entry.edit, icon: 'pencil', onSelect: () => navigate({ page: 'edit', code: item.code }) });
  const remove = actions.onDelete;
  if (remove) {
    items.push({
      id: 'delete',
      label: t.editor.delete,
      icon: 'trash',
      tone: 'danger',
      onSelect: () =>
        actions.paired(item) ? void remove(item) :
        setConfirm({
          key: item.id,
          text: formatMessage(t.entry.deleteQuestion, { entry: item.payload.title }),
          label: t.editor.delete,
          run: async () => {
            setBusy(true);
            try {
              await remove(item);
            } finally {
              setBusy(false);
            }
          },
        }),
    });
  }
  // A menu that could only open the entry adds nothing to its link
  if (!items.some((entry) => entry.id !== 'open')) return { menu: null, bar: null };
  return {
    menu: <ActionMenu label={formatMessage(t.entry.actions, { entry: item.payload.title })} items={items} busy={busy} />,
    bar: confirm && <ConfirmBar confirm={confirm} onClose={() => setConfirm(null)} cancel={t.entry.cancel} />,
  };
}
