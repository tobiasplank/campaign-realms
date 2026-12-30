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
import CharacterAvatar from '../character/CharacterAvatar';
import ChoiceRow from './ChoiceRow';
import type { CharacterOption } from './useDocuments';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/documents';
import { isNpc } from '../../lib/documents/place';
import { matchesSearch } from '../../lib/documents/view';
import { formatMessage } from '../../lib/ui/format';

export interface PassTarget {
  /** `c:<character>` or `w:<world entry>` */
  key: string;
  name: string;
  /** Why it can't be given to them right now: nobody can say who it is, or no key of theirs can be used */
  blocked: string | null;
  /** Characters: what they look like */
  face?: Pick<CharacterOption, 'portrait' | 'art'>;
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
  const meaning = target ? [isNpc(target.key) ? t.npc : formatMessage(t.arrives, { name: target.name }), sealed && t.sealed].filter(Boolean).join(' ') : '';
  const gone = carrier ? formatMessage(t.goneNamed, { name: carrier }) : t.gone;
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
          <Button variant="primary" busy={busy} disabled={!target} onClick={() => target && onPass(target)}>
            {target ? formatMessage(t.submitTo, { name: target.name }) : t.submit}
          </Button>
        </>
      }
    >
      {all.length === 0 ? (
        <p className="text-sm text-fg-muted">{t.nobody}</p>
      ) : (
        <div className="space-y-4">
          <SearchField label={t.search} hideLabel value={query} onChange={setQuery} placeholder={t.search} clearLabel={dictionary.documents.clearSearch} />
          <p className="sr-only" aria-live="polite">
            {target && `${meaning} ${gone}`}
          </p>
          {groups.length === 0 && <p className="text-sm text-fg-muted">{t.noMatches}</p>}
          <div role="radiogroup" aria-label={t.description} className="space-y-4">
            {groups.map((group) => (
              <section key={group.title} className="space-y-2" aria-label={group.title}>
                <h3 className="realm-docs-heading">{group.title}</h3>
                <div className="realm-surface realm-list-rule">
                  {group.entries.map((entry) => {
                    const on = target?.key === entry.key;
                    // In the row itself: below a long list nobody would see it before giving the paper away
                    const hint = on ? (
                      <>
                        {meaning} <b>{gone}</b>
                      </>
                    ) : (
                      entry.blocked
                    );
                    return <ChoiceRow key={entry.key} lead={entry.face ? <CharacterAvatar {...entry.face} size="sm" /> : <Icon name="user" />} name={entry.name} hint={hint} chosen={on} disabled={entry.blocked !== null} onChoose={() => setChosen(entry.key)} />;
                  })}
                </div>
              </section>
            ))}
          </div>
        </div>
      )}
    </Dialog>
  );
}
