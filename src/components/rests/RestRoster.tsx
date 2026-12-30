/** For DM roles after a rest: whose sheet holds it, and who still has the old values. */
import Icon from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import { resting, type OpenRest } from '../../lib/rests/openRest';
import { PersonRow } from './RestList';
import type { RestPerson } from './useRestPeople';

export default function RestRoster({ rest, people, t }: { rest: OpenRest; people: readonly RestPerson[] | null; t: TranslationDictionary['rests'] }) {
  const characters = resting(rest);
  const waits = characters.some(({ taken }) => !taken);
  return (
    <section className="mx-auto max-w-xl space-y-3">
      <h3 className="font-serif text-2xl font-medium text-heading">{t.roster.title}</h3>
      <ul className="realm-surface realm-list-rule px-4">
        {characters.map(({ characterId, taken }) => {
          const person = people?.find(({ id }) => id === characterId);
          return (
            <PersonRow
              key={characterId}
              person={person}
              name={person?.card?.name ?? t.unnamed}
              state={
                <span className="realm-rest-state" data-place={taken ? 'ready' : 'added'}>
                  <Icon name={taken ? 'check' : 'hourglass'} />
                  {taken ? t.roster.taken : t.roster.open}
                </span>
              }
            />
          );
        })}
      </ul>
      <p className="text-sm text-fg-secondary">{waits ? t.roster.hint : t.roster.all}</p>
    </section>
  );
}
