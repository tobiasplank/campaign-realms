/**
 * The parts of the campaign settings and their addresses
 * (`?section=rules&part=currencies`), so links, reloads and the browser's back
 * button lead to a part.
 */
export const SECTIONS = ['general', 'modules', 'rules', 'storage', 'assistant', 'crowns'] as const;
export type SettingsSection = (typeof SECTIONS)[number];
export const RULE_TABS = ['characters', 'currencies', 'wear'] as const;
export type RuleTab = (typeof RULE_TABS)[number];
const MODULE_PARTS = ['encounters', 'journal'] as const;

/** Where the reader is; without a section narrow windows show the list of parts, wide ones the first part */
export type SettingsPlace =
  | { section: null }
  | { section: Exclude<SettingsSection, 'modules' | 'rules'> }
  | { section: 'modules'; part: (typeof MODULE_PARTS)[number] | null }
  | { section: 'rules'; part: RuleTab };

export function readPlace(search: string): SettingsPlace {
  const params = new URLSearchParams(search);
  const section = SECTIONS.find((id) => id === params.get('section'));
  const part = params.get('part');
  if (!section) return { section: null };
  if (section === 'modules') return { section, part: MODULE_PARTS.find((id) => id === part) ?? null };
  if (section === 'rules') return { section, part: RULE_TABS.find((id) => id === part) ?? 'characters' };
  return { section };
}

/** The query of a place; empty for the list */
export function placeQuery(place: SettingsPlace): string {
  if (place.section === null) return '';
  const part = 'part' in place && place.part !== null && place.part !== 'characters' ? `&part=${place.part}` : '';
  return `?section=${place.section}${part}`;
}

/** Which form a place belongs to: places of the same one share what is not saved */
export function formOf(place: SettingsPlace): 'campaign' | 'currencies' | 'wear' | 'assistant' | 'crowns' {
  if (place.section === 'rules' && place.part !== 'characters') return place.part;
  return place.section === 'assistant' || place.section === 'crowns' ? place.section : 'campaign';
}
