/**
 * Giving a paper to one character (plan 20261221_plan_next_stage/07, phase
 * 3): those of the reader's parties and their own others first, then the
 * persons of the world they know. It arrives at once, nobody has to accept
 * it; what a person of the world gets lies with the Dungeon Master. Sharing
 * with the party is an action of its own (`useHandover`).
 */
import { useState } from 'react';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import Icon from '../base/Icon';
import SearchField from '../base/SearchField';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/documents';
import { isNpc } from '../../lib/documents/place';
import { matchesSearch } from '../../lib/documents/view';
import { playersUnread } from '../../lib/campaign/playersUnread';
import { formatMessage } from '../../lib/ui/format';

export interface PassTarget {
  /** `c:<character>` or `w:<world entry>` */
  key: string;
  name: string;
  /** No key of whoever would get it can be used right now */
  blocked: boolean;
}

interface PassDialogProps {
  /** Title of the paper, or what stands outside while it is sealed */
  name: string;
  /** The reader's character that has it; null when they have only one */
  carrier: string | null;
  sealed: boolean;
  characters: PassTarget[];
  /** Persons of the world the reader can read about */
  npcs: PassTarget[];
  dictionary: TranslationDictionary;
  busy: boolean;
  onPass: (target: PassTarget) => void;
  onClose: () => void;
}

export default function PassDialog({ name, carrier, sealed, characters, npcs, dictionary, busy, onPass, onClose }: PassDialogProps) {
  const t = dictionary.documents.passDialog;
  const [chosen, setChosen] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const all = [...characters, ...npcs];
  const found = (list: PassTarget[]) => list.filter((entry) => matchesSearch(entry.name.toLowerCase(), query));
  const groups = [
    { title: t.characters, entries: found(characters) },
    { title: t.npcs, entries: found(npcs) },
  ].filter((group) => group.entries.length > 0);
  // What the search hides is not given away by accident
  const target = groups.flatMap((group) => group.entries).find((entry) => entry.key === chosen && !entry.blocked);
  const meaning = target ? [isNpc(target.key) ? t.npc : formatMessage(t.arrives, { name: target.name }), carrier ? formatMessage(t.goneNamed, { name: carrier }) : t.gone, sealed && t.sealed].filter(Boolean).join(' ') : '';
  return (
    <Dialog
      open
      onClose={onClose}
      title={formatMessage(t.title, { name })}
      description={t.description}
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
      {all.length === 0 ? (
        <p className="text-sm text-fg-muted">{playersUnread() ?? t.nobody}</p>
      ) : (
        <div className="space-y-4">
          {characters.length === 0 && playersUnread() && <p className="text-sm text-fg-muted">{playersUnread()}</p>}
          <SearchField label={t.search} hideLabel value={query} onChange={setQuery} placeholder={t.search} clearLabel={dictionary.documents.clearSearch} />
          <p className="sr-only" aria-live="polite">
            {meaning}
          </p>
          {groups.length === 0 && <p className="text-sm text-fg-muted">{t.noMatches}</p>}
          {groups.map((group) => (
            <section key={group.title} className="space-y-2" aria-label={group.title}>
              <h3 className="text-xs font-medium text-fg-secondary">{group.title}</h3>
              {group.entries.map((entry) => {
                const on = target?.key === entry.key;
                return (
                  <button key={entry.key} type="button" aria-pressed={on} disabled={entry.blocked} onClick={() => setChosen(on ? null : entry.key)} className="realm-docs-receiver flex w-full items-center gap-3 rounded-lg border border-line-subtle bg-surface p-3 text-left">
                    <Icon name="user" className="shrink-0 text-accent" />
                    <span className="min-w-0 flex-1">
                      <span className={`block text-sm font-semibold wrap-anywhere ${entry.blocked ? 'text-fg-muted' : 'text-fg'}`}>{entry.name}</span>
                      {/* In the row itself: below a long list nobody would see it before giving the paper away */}
                      {on && <span className="block text-xs text-fg-secondary">{meaning}</span>}
                      {entry.blocked && <span className="block text-2xs text-fg-muted">{t.blocked}</span>}
                    </span>
                    {on && <Icon name="check-circle" className="shrink-0 text-accent" />}
                  </button>
                );
              })}
            </section>
          ))}
        </div>
      )}
    </Dialog>
  );
}
