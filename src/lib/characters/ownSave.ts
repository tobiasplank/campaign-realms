/**
 * How the owner's wizard stores its draft while another of their devices may
 * take over what a DM role changed (mergeOwn.ts). What the draft stands on and
 * what the server holds are kept apart: the draft never learns of the DM
 * role's change, so until the page loads again every save, also one after a
 * failure, puts only what was changed here on top of it.
 */
import type { Identity } from '../crypto/identity';
import { parseCharacterCard, parseCharacterSheet, parseCharacterStory } from '../rules/srd521/parse';
import { CharacterApiError, newSectionHandle, type SectionHandle, type SectionValues } from './client';
import type { EditableSections } from './edits';

type Section = keyof EditableSections;
type Texts = Partial<Record<Section, string>>;

/** The draft's sections; without a name there is no card yet */
export type DraftSections = Omit<EditableSections, 'card'> & { card: EditableSections['card'] | null };

export interface StoredDraft {
  id: string;
  keyVersion: number;
  handles: Partial<Record<Section, SectionHandle>>;
  /** JSON of every section as the server holds it, to skip unchanged sections */
  saved: Texts;
  /** JSON of every section as the draft had it when that was stored or opened */
  from: Texts;
}

const SECTIONS = ['sheet', 'card', 'story'] as const;

function read(texts: Texts): EditableSections | null {
  const [card, sheet, story] = [texts.card, texts.sheet, texts.story].map((json): unknown => (json === undefined ? null : JSON.parse(json)));
  const parsed = { card: parseCharacterCard(card), sheet: parseCharacterSheet(sheet), story: parseCharacterStory(story) };
  return parsed.card && parsed.sheet ? { card: parsed.card, sheet: parsed.sheet, story: parsed.story } : null;
}

const conflict = () => new CharacterApiError(409, 'conflict');

/**
 * Stores every changed section, `sheet` first; answers with what is stored.
 * `target` is kept current section by section, so a failure in between leaves
 * nothing out. `merges`: false for drafts, which no DM role can change.
 */
export async function saveDraft(
  target: StoredDraft,
  mine: DraftSections,
  identity: Identity,
  merges: boolean,
  save: <S extends Section>(section: S, value: SectionValues[S], handle: SectionHandle, previous: string | undefined) => Promise<SectionHandle>,
): Promise<DraftSections> {
  const { card } = mine;
  const store = async (sections: DraftSections) => {
    const put = async <S extends Section>(section: S, value: SectionValues[S] | null) => {
      if (!value) return;
      const json = JSON.stringify(value);
      if (target.saved[section] !== json) {
        target.handles[section] = await save(section, value, target.handles[section] ?? newSectionHandle(target.keyVersion), target.saved[section]);
        target.saved[section] = json;
      }
      if (mine[section]) target.from[section] = JSON.stringify(mine[section]);
    };
    await put('sheet', sections.sheet);
    await put('card', sections.card);
    await put('story', sections.story);
    return sections;
  };
  /** Another device stored since the draft was opened */
  const onTop = async (): Promise<DraftSections> => {
    if (SECTIONS.every((section) => target.from[section] === target.saved[section])) return mine;
    const [from, saved] = [read(target.from), read(target.saved)];
    const merged = card && from && saved ? await (await import('./mergeOwn')).mergeSections(target.id, from, { ...mine, card }, saved) : null;
    if (!merged) throw conflict();
    return merged;
  };
  try {
    return await store(await onTop());
  } catch (err) {
    if (!merges || !card || !(err instanceof CharacterApiError && err.status === 409)) throw err;
    const from = read(target.from);
    const newer = from && (await (await import('./mergeOwn')).onTopOfNewer(target.id, target.keyVersion, from, { ...mine, card }, identity));
    if (!newer) throw err;
    target.handles = { ...target.handles, ...newer.handles };
    for (const section of SECTIONS) if (newer.stored[section]) target.saved[section] = JSON.stringify(newer.stored[section]);
    return store(newer.sections);
  }
}
