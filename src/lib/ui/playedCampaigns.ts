/**
 * Whom the member plays in each campaign on the page after signing in
 * (redesign, plan 20261230_plan_redesign_foundation.md, stage 3). The server
 * only knows which characters are in it (`data-played-by`); their names come
 * from the character list once it has opened them. The sentence stands in the
 * page's language beside it (`data-play-as`).
 */
import { ownNames, watchOwnNames } from '../characters/ownNames';
import { formatMessage } from './format';

/** "You play Edda and Siv"; null until every name is known */
export function playedText(template: string, characterIds: readonly string[], names: ReadonlyMap<string, string>, lang: string): string | null {
  const known = characterIds.flatMap((id) => names.get(id) ?? []);
  if (known.length === 0 || known.length < characterIds.length) return null;
  return formatMessage(template, { characters: new Intl.ListFormat(lang, { type: 'conjunction' }).format(known) });
}

export function namePlayedCampaigns(): void {
  const show = () => {
    for (const line of document.querySelectorAll<HTMLElement>('[data-played-by][data-play-as]')) {
      const text = playedText(line.dataset.playAs ?? '', (line.dataset.playedBy ?? '').split(' '), ownNames(), document.documentElement.lang);
      if (text !== null && line.textContent !== text) line.textContent = text;
    }
  };
  watchOwnNames(show);
  show();
}
