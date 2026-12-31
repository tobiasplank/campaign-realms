/**
 * Takes a person or a character into an organization (DM roles): who, with
 * which rank, and whether only DM roles know of it. A name nobody has yet
 * leads to the form of a new person who belongs to it. Loads when it is asked
 * for (WorldEntry.tsx).
 */
import { useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import ComboboxField from '../base/ComboboxField';
import Dialog from '../base/Dialog';
import { RankField, SecretField } from './TiesFields';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/world';
import '../../i18n/parts/worldEdit';
import { compareLabels } from '../../lib/ui/collate';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import { matchesKind, type WorldNode } from '../../lib/world';
import { CodeFileError } from '../../lib/ui/codeFile';
import { saveProblem } from './saveProblem';
import type { Membership } from '../../lib/world/ties';
import { knownRanks, type WorldView } from '../../lib/world/views';

interface AddMemberProps {
  group: WorldNode;
  groups: WorldView;
  dictionary: TranslationDictionary;
  onAdd: (member: WorldNode, membership: Membership) => Promise<void>;
  onNew: (title: string, membership: Membership) => void;
  onClose: () => void;
}

export default function AddMember({ group, groups, dictionary, onAdd, onNew, onClose }: AddMemberProps) {
  const t = dictionary.world.page;
  const [who, setWho] = useState<string | null>(null);
  const [rank, setRank] = useState<string | undefined>();
  const [secret, setSecret] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const people = useMemo(() => [...groups.byId.values()].filter((node) => matchesKind(node.payload.type, 'person')), [groups]);
  const options = useMemo(
    () =>
      people
        .filter((node) => !node.ties?.member.some(({ id }) => id === group.id))
        .map((node) => ({ value: node.id, label: node.character ? `${node.payload.title} (${t.character})` : node.payload.title }))
        .sort((a, b) => compareLabels(a.label, b.label, document.documentElement.lang)),
    [people, group.id, t.character],
  );
  const chosen = who ? groups.byId.get(who) : undefined;
  const hidden = [group, chosen].find((node) => node?.visibility === 'gm')?.payload.title ?? null;
  const membership: Membership = { id: group.id, ...(rank ? { rank } : {}), ...(secret && hidden === null ? { secret: true } : {}) };

  const add = async () => {
    if (!chosen) return setError(dictionary.worldEdit.memberMissing);
    // Somebody else was faster: what they said of the rank stays
    if (chosen.ties?.member.some(({ id }) => id === group.id)) return setError(formatMessage(dictionary.worldEdit.memberAlready, { name: chosen.payload.title }));
    setBusy(true);
    setError(null);
    try {
      await onAdd(chosen, membership);
      showToast(formatMessage(dictionary.worldEdit.memberAdded, { name: chosen.payload.title }), 'success');
      onClose();
    } catch (err) {
      console.error('[world] Adding a member failed:', err instanceof Error ? err.name : 'unknown');
      setError(err instanceof CodeFileError ? saveProblem(err, dictionary, '') : dictionary.worldEdit.memberFailed);
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      title={t.addMember}
      description={formatMessage(dictionary.worldEdit.addMemberAbout, { name: group.payload.title })}
      onClose={onClose}
      closeLabel={dictionary.world.close}
      footer={
        <Button variant="primary" busy={busy} onClick={() => void add()}>
          {dictionary.worldEdit.memberAdd}
        </Button>
      }
    >
      <div className="space-y-5">
        {error && <Alert tone="danger">{error}</Alert>}
        <ComboboxField
          label={dictionary.worldEdit.memberName}
          single
          options={options}
          value={who ? [who] : []}
          onChange={([id]) => setWho(id ?? null)}
          searchLabel={dictionary.worldEdit.memberSearch}
          placeholder={dictionary.worldEdit.memberSearch}
          clearLabel={dictionary.worldEdit.memberClear}
          noMatches={dictionary.worldEdit.memberNone}
          create={{ label: dictionary.worldEdit.memberNew, onCreate: (title) => onNew(title, membership) }}
        />
        <RankField dictionary={dictionary} ranks={knownRanks(group, people)} value={rank} onChange={setRank} />
        <SecretField dictionary={dictionary} value={secret} hidden={hidden} onChange={setSecret} />
      </div>
    </Dialog>
  );
}
