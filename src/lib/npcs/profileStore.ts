/**
 * Changing the name, role, picture and story of an NPC directly on its page
 * (plan 20261229_plan_npc_like_characters.md, phase 2). Card and story are one
 * section each, but every field is saved on its own: a change goes onto the
 * newest revision, so two DM roles who write different fields don't get in
 * each other's way. Only the same field changed by both is a conflict.
 */
import type { CampaignKeys } from '../campaign/keys';
import { CharacterApiError, type SectionHandle } from '../characters/client';
import type { Identity } from '../crypto/identity';
import type { CharacterCardSection, CharacterStorySection, StoryField } from '../rules/srd521/parse';
import { fetchNpcs, openNpcSection } from './client';
import { saveNpcSection } from './saving';
import type { NpcRecord } from './wire';

/** Someone else changed the same field since it was shown here */
export class NpcProfileChanged extends Error {
  override name = 'NpcProfileChanged';
}

/** A text typed over the one that was `shown`; all are compared without spaces around them. One left as shown is nobody's change */
export function typedOver(stored: string, shown: string, text: string): string {
  const next = text.trim();
  if (next === shown.trim() || stored.trim() === next) return stored;
  if (stored.trim() !== shown.trim()) throw new NpcProfileChanged();
  return next;
}

interface Sections {
  card: CharacterCardSection;
  story: CharacterStorySection;
}

interface Opened<S extends keyof Sections> {
  value: Sections[S];
  handle: SectionHandle;
}

const TRIES = 3;

async function changeSection<S extends keyof Sections>(
  section: S,
  record: NpcRecord,
  opened: Opened<S>,
  change: (stored: Sections[S]) => Sections[S],
  keys: CampaignKeys,
  identity: Identity,
): Promise<Opened<S>> {
  let current = opened;
  for (let attempt = 1; ; attempt += 1) {
    const value = change(current.value);
    if (value === current.value) return current;
    try {
      return { value, handle: await saveNpcSection(record.campaignId, record.id, section, value as Parameters<typeof saveNpcSection<S>>[3], current.handle, keys, identity) };
    } catch (err) {
      if (attempt >= TRIES || !(err instanceof CharacterApiError) || err.status !== 409) throw err;
    }
    const list = await fetchNpcs(record.campaignId);
    const newest = list.records.find((entry) => entry.id === record.id);
    const again = newest ? await openNpcSection(newest, section, list, keys, identity) : null;
    if (!again?.ok) throw new CharacterApiError(422, 'locked');
    current = { value: again.value as Sections[S], handle: again.handle };
  }
}

export const changeNpcCard = (record: NpcRecord, opened: Opened<'card'>, change: (stored: CharacterCardSection) => CharacterCardSection, keys: CampaignKeys, identity: Identity): Promise<Opened<'card'>> =>
  changeSection('card', record, opened, change, keys, identity);

/** Name and role (the card's `classLabel`) as typed over what was shown */
export function renamed(card: CharacterCardSection, shown: { name: string; role: string }, typed: { name: string; role: string }): CharacterCardSection {
  const name = typedOver(card.name, shown.name, typed.name);
  const classLabel = typedOver(card.classLabel, shown.role, typed.role);
  return name === card.name && classLabel === card.classLabel ? card : { ...card, name, classLabel };
}

/** Name as typed over what was shown, and the level the card's readers see beside it */
export function withLevel(card: CharacterCardSection, shown: string, typed: string, level: number): CharacterCardSection {
  const name = typedOver(card.name, shown, typed);
  return name === card.name && level === card.level ? card : { ...card, name, level };
}

/** One field of the story; what only DM roles note goes through secretStore.ts */
export const saveNpcStoryField = (
  record: NpcRecord,
  opened: Opened<'story'>,
  field: Exclude<StoryField, 'secrets'>,
  { shown, text }: { shown: string; text: string },
  keys: CampaignKeys,
  identity: Identity,
): Promise<Opened<'story'>> =>
  changeSection(
    'story',
    record,
    opened,
    (story) => {
      const next = typedOver(story.fields[field], shown, text);
      return next === story.fields[field] ? story : { ...story, fields: { ...story.fields, [field]: next } };
    },
    keys,
    identity,
  );
