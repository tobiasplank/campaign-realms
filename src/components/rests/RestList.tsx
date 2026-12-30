/** What the rest brings to whom, and who is ready. */
import type { ReactNode } from 'react';
import Icon, { type IconName } from '../base/Icon';
import CharacterAvatar from '../character/CharacterAvatar';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characters';
import '../../i18n/parts/rests';
import type { RestCharacter } from '../../lib/rests/openRest';
import { gainText } from '../../lib/rests/texts';
import type { RestPlace } from '../../lib/rests/wire';
import type { RestPerson } from './useRestPeople';

const ICONS: Record<RestPlace, IconName> = { waiting: 'hourglass', ready: 'check', added: 'user-plus', out: 'close' };

export function PersonRow({ person, name, state, children }: { person: RestPerson | undefined; name: string; state: ReactNode; children?: ReactNode }) {
  return (
    <li className="realm-rest-row">
      <span className="realm-rest-face">
        <CharacterAvatar portrait={person?.card?.portrait ?? null} art={person?.card?.art} />
      </span>
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <b className="font-serif text-xl font-semibold leading-tight text-heading">{name}</b>
          {state}
        </div>
        {children}
      </div>
    </li>
  );
}

interface RestListProps {
  characters: readonly RestCharacter[];
  people: readonly RestPerson[] | null;
  minutes: number;
  lang: string;
  dictionary: TranslationDictionary;
}

export default function RestList({ characters, people, minutes, lang, dictionary }: RestListProps) {
  const t = dictionary.rests;
  if (characters.length === 0) return <p className="realm-surface px-4 py-3 text-sm text-fg-secondary">{t.nobody}</p>;
  return (
    <ul className="realm-surface realm-list-rule px-4">
      {characters.map(({ characterId, place, gains }) => {
        const person = people?.find(({ id }) => id === characterId);
        return (
          <PersonRow
            key={characterId}
            person={person}
            name={person?.card?.name ?? t.unnamed}
            state={
              <span className="realm-rest-state" data-place={place}>
                <Icon name={ICONS[place]} />
                {t.places[place]}
              </span>
            }
          >
            <p className="text-xs text-fg">{gains ? gainText(gains, minutes, lang, t, dictionary.characters.rolls) : t.unknownGains}</p>
          </PersonRow>
        );
      })}
    </ul>
  );
}
