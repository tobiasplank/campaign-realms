/**
 * Styles by area (plan 20261223_audit_2a_fixplan.md, S6): global.css is on
 * every page, the area files only where a component imports them. A component
 * that names a class of an area file must import that file itself, otherwise
 * it stands unstyled wherever nobody else brings it.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, posix, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(import.meta.dirname, '../..');
const AREAS = ['play', 'sheet', 'fight', 'chase', 'campaign', 'writing', 'releases', 'releases.late', 'factions'] as const;

/** Shown only by components that bring the styles, so that a page doesn't carry them for a part that loads later */
const BROUGHT_BY: Readonly<Record<string, { area: (typeof AREAS)[number]; by: readonly string[]; /** Parts that stand only inside those of `by` */ inside?: readonly string[] }>> = {
  'components/releases/FullPicture.tsx': { area: 'releases', by: ['components/releases/NoteView.tsx', 'components/releases/WhatsNewDialog.tsx'] },
  // The character sheet shows documents that load later
  'components/codex/Veil.tsx': {
    area: 'writing',
    by: ['components/codex/GalleryEditor.tsx', 'components/codex/WikiDocView.tsx', 'components/codex/WikiGallery.tsx'],
    inside: ['components/mentions/mentions.tsx', 'components/quests/VeiledQuest.tsx'],
  },
  'components/mentions/mentions.tsx': {
    area: 'writing',
    by: ['components/campaign/cockpit/CockpitNotes.tsx', 'components/documents/DocumentsApp.tsx', 'components/documents/SheetDocuments.tsx', 'components/journal/JournalApp.tsx', 'components/mentions/MentionField.tsx', 'components/mentions/MentionTextEditor.tsx', 'components/quests/QuestsApp.tsx'],
    inside: ['components/documents/DocumentPaper.tsx', 'components/documents/DocumentPassages.tsx', 'components/quests/QuestDetails.tsx'],
  },
};

/** The component brings the area's styles: with the page, or by address for `later` (lib/ui/lateStyles.ts) */
const brings = (path: string, source: string, area: string): boolean => {
  const file = posix.join(relative(posix.dirname(path), 'styles').replaceAll('\\', '/'), `${area}.css`);
  if (source.includes(`import '${file}'`)) return true;
  // A late file may bring more than its own area
  const late = /from '[./]*styles\/([\w-]+\.late\.css)\?url'/.exec(source)?.[1];
  if (late && /^export \{ styles \}/m.test(source) && readFileSync(join(SRC, 'styles', late), 'utf8').includes(`@import './${area}.css'`)) return true;
  return (/^export (const styles = |\{ styles \})/m.test(source) && source.includes(`from '${file.replace(/(\.late)?\.css$/, '.late.css')}?url'`));
};

const classesOf = (name: string): Set<string> => {
  const css = readFileSync(join(SRC, 'styles', `${name}.css`), 'utf8').replace(/\/\*[^]*?\*\//g, '');
  return new Set((css.match(/\.realm-[\w-]+/g) ?? []).map((found) => found.slice(1)));
};

/** Classes with a rule of their own in the file */
const definedIn = (name: string): string[] => [...readFileSync(join(SRC, 'styles', `${name}.css`), 'utf8').matchAll(/^\.(realm-[\w-]+)(?:,| \{)/gm)].map((match) => match[1]);

const components = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .map((path) => path.replaceAll('\\', '/'))
  .filter((path) => /\.(tsx?|astro)$/.test(path) && !path.includes('__tests__') && !path.startsWith('pages/dev/'));

/** The realm classes a component names, and the beginnings it completes at run time (`realm-veil--v${n}`) */
function named(source: string): (candidate: string) => boolean {
  const code = source.replace(/^\s*(\/\/|\*|\/\*).*$/gm, '');
  const whole = new Set(code.match(/realm-[\w-]+/g) ?? []);
  const begun = [...code.matchAll(/(realm-[\w-]+)\$\{/g)].map((match) => match[1]);
  return (candidate) => whole.has(candidate) || begun.some((start) => candidate.startsWith(start));
}

describe('styles by area', () => {
  const everywhere = classesOf('global');
  const sources = components.map((path) => ({ path, source: readFileSync(join(SRC, path), 'utf8') }));

  it.each(AREAS)('%s.css is imported by every component that uses its classes', (area) => {
    // A class of another area that only a stronger variant names here belongs to that area
    const elsewhere = new Set(AREAS.filter((other) => other !== area).flatMap((other) => definedIn(other)));
    const own = [...classesOf(area)].filter((name) => !everywhere.has(name) && !elsewhere.has(name));
    expect(own.length).toBeGreaterThan(0);
    const missing = sources.filter(({ path, source }) => own.some(named(source)) && BROUGHT_BY[path]?.area !== area && !brings(path, source, area)).map(({ path }) => path);
    expect(missing).toEqual([]);
  });

  it.each(Object.entries(BROUGHT_BY))('%s is shown only by components that bring its styles', (path, { area, by, inside = [] }) => {
    const [folder, name] = [posix.dirname(path), posix.basename(path, '.tsx')];
    const users = sources.filter((other) => other.source.includes(`/${posix.basename(folder)}/${name}'`) || (posix.dirname(other.path) === folder && other.source.includes(`'./${name}'`)));
    expect(users.map((user) => user.path).sort()).toEqual([...by, ...inside].sort());
    for (const user of users.filter((user) => by.includes(user.path))) expect(brings(user.path, user.source, area), user.path).toBe(true);
  });

  it('keeps the classes of an area in one file', () => {
    const seen = new Map<string, string>();
    const twice: string[] = [];
    for (const area of AREAS) {
      const css = readFileSync(join(SRC, 'styles', `${area}.css`), 'utf8').replace(/\/\*[^]*?\*\//g, '');
      for (const [, name] of css.matchAll(/^\.(realm-[\w-]+) \{/gm)) {
        if (seen.has(name) && seen.get(name) !== area) twice.push(`${name}: ${seen.get(name)}, ${area}`);
        seen.set(name, area);
      }
    }
    expect(twice).toEqual([]);
  });

  // Pages load the area files in different orders
  it('writes a variant of a class from another area stronger than the class itself', () => {
    const blocks = AREAS.flatMap((area) => {
      const css = readFileSync(join(SRC, 'styles', `${area}.css`), 'utf8').replace(/\/\*[^]*?\*\//g, '');
      return [...css.matchAll(/^\.(realm-[\w-]+) \{([^}]*)\}/gm)].map(([, name, body]) => ({ area, name, properties: [...body.matchAll(/^\s*([\w-]+):/gm)].map((match) => match[1]) }));
    });
    const weak = blocks.flatMap((variant) =>
      blocks
        .filter((base) => base.area !== variant.area && variant.name.startsWith(`${base.name}--`) && base.properties.some((property) => variant.properties.includes(property)))
        .map((base) => `.${base.name}.${variant.name} (${variant.area})`),
    );
    expect(weak).toEqual([]);
  });
});
