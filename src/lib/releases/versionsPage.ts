/**
 * What the versions page shows (plan
 * 20261221_plan_next_stage/01_versioning.md, phase 3): every version with a
 * note the reader may see, then the states that went online before notes
 * existed as short points, and the first steps before that. Pure.
 */
import { isMemberPart, RELEASE_AREAS, type ReleaseArea } from './areas';
import { slideFor, type DialogSlide, type LocalizedText, type ReleaseNote } from './notes';
import type { Locale } from '../../i18n';
import type { BuiltRelease } from '../versions/current';
import type { HistoricVersion } from '../versions/history';
import { PART_IDS } from '../versions/parts';
import { formatVersion } from '../versions/version';

export interface VersionBlock {
  version: string;
  date: string;
  /** Large cards */
  highlights: ReleaseNote[];
  others: ReleaseNote[];
  /** Only versions from before notes existed */
  history: { points: LocalizedText[]; art: string | null; areas: ReleaseArea[] } | null;
}

export interface VersionsPage {
  /** Newest first */
  blocks: VersionBlock[];
  /** Milestones before the first deployment, oldest first */
  beginnings: HistoricVersion[];
  /** Areas with something to show, in their usual order */
  areas: ReleaseArea[];
}

const areasOf = (row: HistoricVersion): ReleaseArea[] => PART_IDS.filter((part) => isMemberPart(part) && row.parts[part]);

/** `notes` are the ones the reader may see, newest first; `area` narrows everything but the list of areas */
export function versionsPage(notes: readonly ReleaseNote[], built: readonly BuiltRelease[], history: readonly HistoricVersion[], area: ReleaseArea | null): VersionsPage {
  const online = history.filter((row) => row.online).map((row) => ({ version: formatVersion(row.version), date: row.date, row }));
  const all = [...online, ...built.map((release) => ({ version: release.version, date: release.date, row: null }))].reverse();
  const newest = all[0]?.version;
  const known = new Set(all.map(({ version }) => version));
  /** A note nobody gave a version belongs to the newest one */
  const versionOf = (note: ReleaseNote) => (note.version && known.has(note.version) ? note.version : newest);

  const found = new Set<ReleaseArea>();
  const blocks = all.flatMap(({ version, date, row }): VersionBlock[] => {
    const own = notes.filter((note) => versionOf(note) === version);
    if (own.length > 0) {
      for (const note of own) found.add(note.area);
      const shown = own.filter((note) => !area || note.area === area);
      if (shown.length === 0) return [];
      return [{ version, date, highlights: shown.filter((note) => note.highlight), others: shown.filter((note) => !note.highlight), history: null }];
    }
    if (!row) return [];
    const areas = areasOf(row);
    for (const entry of areas) found.add(entry);
    return !area || areas.includes(area) ? [{ version, date, highlights: [], others: [], history: { points: row.points, art: row.art, areas } }] : [];
  });
  return { blocks, beginnings: area ? [] : history.filter((row) => !row.online), areas: RELEASE_AREAS.filter((entry) => found.has(entry)) };
}

/** One step of the large view: a note, or one of the slides of a note from before the console */
export interface NoteStep extends DialogSlide {
  version: string;
  date: string;
}

/** Every note on the page in its order (large cards first), in the reader's language */
export const noteSteps = (blocks: readonly VersionBlock[], locale: Locale): NoteStep[] =>
  blocks.flatMap(({ version, date, highlights, others }) =>
    [...highlights, ...others].flatMap((note) =>
      note.slides.map((slide) => ({ ...slideFor(note, slide, locale), version, date })),
    ),
  );

/** Which note of its version a step is, counted from 1 */
export function placeInVersion(steps: readonly NoteStep[], index: number): { n: number; total: number } {
  const version = steps[index]?.version;
  const own = steps.filter((step) => step.version === version);
  return { n: steps.slice(0, index + 1).filter((step) => step.version === version).length, total: own.length };
}
