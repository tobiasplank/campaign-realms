/**
 * Copying spells into a spellbook (SRD 5.2.1, Wizard: "Expanding Your
 * Book"): a Wizard spell of a level the Wizard has spell slots for, found
 * on a scroll or in another spellbook, takes 2 hours and 50 GP per spell
 * level to copy. The copy changes the build (`<prefix>.spellbook.copied`),
 * so in a campaign the DM approves it like any other change of the sheet.
 *
 * The cost is shown, not booked: the sheet keeps only the starting coins,
 * the treasure of the adventure lives outside it.
 */
import { resolveBuild, SPELLBOOK_COPIES_MAX, type ResolvedBuild } from './choices.ts';
import type { RulesContent } from './content.ts';
import type { CharacterBuild } from './types.ts';

export const copiedSlotId = (prefix: string): string => `${prefix}.spellbook.copied`;

/** Time and gold of copying a spell of `level` */
export const copyCost = (level: number): { hours: number; gp: number } => ({ hours: 2 * level, gp: 50 * level });

/** A class of the build with a spellbook */
export interface SpellbookClass {
  prefix: string;
  class: string;
  /** Spells in the book: the ones of the class levels and the copied ones */
  book: string[];
  /** Spells that may be copied now: of the class list, levels with spell slots, not in the book */
  candidates: string[];
  /** The book holds as many copies as a build stores */
  full: boolean;
}

export function spellbookClasses(resolved: ResolvedBuild): SpellbookClass[] {
  const result: SpellbookClass[] = [];
  for (const cls of resolved.classes) {
    if (!cls.entry.data.spellcasting?.spellbook) continue;
    const slot = resolved.slots.find((candidate) => candidate.id === `${cls.prefix}.spellbook`);
    if (!slot) continue;
    const copied = resolved.picks.get(copiedSlotId(cls.prefix)) ?? [];
    const book = [...(resolved.picks.get(slot.id) ?? []), ...copied];
    result.push({
      prefix: cls.prefix,
      class: cls.entry.ref,
      book,
      candidates: (slot.options ?? []).filter((ref) => !book.includes(ref)),
      full: copied.length >= SPELLBOOK_COPIES_MAX,
    });
  }
  return result;
}

/** The build with `spell` copied into the spellbook of the class at `prefix`; null when it can't be copied */
export function copySpell(build: CharacterBuild, content: RulesContent, prefix: string, spell: string): CharacterBuild | null {
  const entry = spellbookClasses(resolveBuild(build, content)).find((candidate) => candidate.prefix === prefix);
  if (!entry || entry.full || !entry.candidates.includes(spell)) return null;
  const id = copiedSlotId(prefix);
  return { ...build, choices: { ...build.choices, [id]: [...(build.choices[id] ?? []), spell] } };
}
