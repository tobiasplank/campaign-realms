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
const AREAS = ['play', 'sheet', 'sheet-phone', 'spellbook.late', 'inventory.late', 'fight', 'fight.late', 'fight-field.late', 'lobby.late', 'encounter-plan.late', 'bottom-search', 'step-slider', 'chase.late', 'campaign', 'party', 'dashboard', 'start', 'parchment', 'session-clock.late', 'rest.late', 'increase.late', 'writing', 'collab', 'collab.late', 'releases', 'releases.late', 'catalog', 'assistant', 'factions', 'maps', 'maps.late', 'map-drawing.late', 'map-fog.late', 'campaign-setup', 'welcome', 'auth', 'new-password', 'legal', 'admin', 'settings', 'settings-look', 'world', 'world.late', 'world-tree.late', 'campaign-head', 'wizard', 'conform', 'level-up', 'level-up.late', 'table', 'present.late', 'words', 'library', 'shops'] as const;

/** Shown only by components that bring the styles, so that a page doesn't carry them for a part that loads later */
const BROUGHT_BY: Readonly<Record<string, { area: (typeof AREAS)[number] | readonly (typeof AREAS)[number][]; by: readonly string[]; /** Parts that stand only inside those of `by` */ inside?: readonly string[] }>> = {
  'components/character/IncreaseQuestions.tsx': { area: 'increase.late', by: ['components/character/ProposalPanel.tsx', 'components/character/SheetFixes.tsx'] },
  'components/character/sheet/SpellCards.tsx': { area: 'spellbook.late', by: ['components/character/sheet/SpellbookTab.tsx'] },
  'components/character/sheet/SpellPreparePanel.tsx': { area: 'spellbook.late', by: ['components/character/sheet/SpellbookTab.tsx'] },
  'components/releases/FullPicture.tsx': { area: 'releases', by: ['components/releases/WhatsNewDialog.tsx'], inside: ['components/releases/NoteView.tsx'] },
  'components/feedback/reportParts.tsx': { area: 'releases', by: ['components/feedback/BugDialog.tsx', 'components/feedback/FeedbackDialog.tsx'] },
  'components/releases/NotePicture.tsx': { area: 'releases', by: ['components/releases/NoteCard.tsx', 'components/releases/NoteViewer.tsx', 'components/releases/WhatsNewDialog.tsx'], inside: ['components/releases/NoteRow.tsx'] },
  'components/releases/NoteRow.tsx': { area: 'releases', by: ['components/releases/WhatsNewDialog.tsx', 'pages/versions.astro'] },
  'components/releases/NoteView.tsx': { area: 'releases', by: ['components/admin/AdminReleaseNotes.tsx', 'components/releases/NoteViewer.tsx', 'components/releases/WhatsNewDialog.tsx'] },
  'components/encounters/EndPicture.tsx': { area: 'fight.late', by: ['components/encounters/EncounterSummary.tsx', 'components/encounters/PursuitCaught.tsx'] },
  // The action panel stands inside the running fight, which loads the styles of its choice
  'components/base/BottomSearch.tsx': { area: 'bottom-search', by: [], inside: ['components/campaign/cockpit/AskRollDialog.tsx', 'components/encounters/ActionField.tsx'] },
  'components/encounters/ActionField.tsx': { area: ['fight-field.late', 'bottom-search'], by: [], inside: ['components/encounters/EncounterAttacks.tsx'] },
  'components/encounters/EncounterAttacks.tsx': { area: 'fight-field.late', by: ['components/encounters/EncounterRun.tsx'] },
  'components/encounters/FightChecks.tsx': { area: 'fight-field.late', by: [], inside: ['components/encounters/EncounterAttacks.tsx'] },
  'components/encounters/FightReading.tsx': { area: 'fight-field.late', by: [], inside: ['components/encounters/EncounterAttacks.tsx'] },
  'components/encounters/ActionCards.tsx': {
    area: 'fight-field.late',
    by: [],
    inside: ['EncounterAttacks', 'FightReading', 'GrabPart', 'PursuitAttack', 'PursuitHurdle', 'PursuitTurn'].map((name) => `components/encounters/${name}.tsx`),
  },
  // The steps of planning stand inside the wizard, which brings their styles
  'components/encounters/LootStep.tsx': { area: 'encounter-plan.late', by: ['components/encounters/EncounterWizard.tsx'] },
  'components/encounters/SlidesEditor.tsx': { area: 'encounter-plan.late', by: ['components/encounters/EncounterWizard.tsx'] },
  'components/encounters/ParticipantBoard.tsx': { area: 'encounter-plan.late', by: ['components/encounters/EncounterWizard.tsx'] },
  'components/encounters/FactionBoard.tsx': { area: 'encounter-plan.late', by: [], inside: ['components/encounters/ParticipantBoard.tsx'] },
  'components/encounters/ParticipantGroup.tsx': { area: 'encounter-plan.late', by: [], inside: ['components/encounters/FactionBoard.tsx', 'components/encounters/ParticipantBoard.tsx'] },
  'components/encounters/ParticipantTile.tsx': { area: 'encounter-plan.late', by: [], inside: ['components/encounters/ParticipantBoard.tsx'] },
  'components/maps/MapPage.tsx': {
    area: 'maps.late',
    by: ['components/maps/OpenMapPage.tsx', 'components/maps/draw/DrawPage.tsx', 'components/maps/fog/FogPage.tsx'],
    inside: ['GridPanel', 'PlaceWindow', 'PlacesPanel', 'ThisMapPanel', 'figures/FigurePanel', 'figures/FigureWindow', 'roads/MeansForm', 'roads/MeansPanel', 'roads/RoadList', 'roads/RoadPanel', 'roads/RoutePanel'].map((name) => `components/maps/${name}.tsx`),
  },
  'components/maps/MapView.tsx': { area: 'maps.late', by: ['components/maps/OpenMapPage.tsx', 'components/maps/fog/FogPage.tsx'], inside: ['components/maps/PlacesPanel.tsx'] },
  'components/maps/PlaceWindow.tsx': { area: 'maps.late', by: ['components/maps/OpenMapPage.tsx'] },
  'components/maps/GridFrame.tsx': { area: 'maps.late', by: ['components/maps/OpenMapPage.tsx'] },
  'components/maps/GridPanel.tsx': { area: 'maps.late', by: ['components/maps/OpenMapPage.tsx'] },
  'components/maps/MeasureBar.tsx': { area: 'maps.late', by: ['components/maps/OpenMapPage.tsx'], inside: ['components/maps/figures/FigureLayer.tsx'] },
  'components/maps/figures/FigureChosen.tsx': { area: 'maps.late', by: ['components/maps/OpenMapPage.tsx'] },
  'components/maps/figures/FigurePanel.tsx': { area: 'maps.late', by: ['components/maps/OpenMapPage.tsx'], inside: ['components/maps/figures/useFigures.ts', 'components/maps/figures/useLineup.ts'] },
  'components/maps/figures/FiguresNote.tsx': { area: 'maps.late', by: ['components/maps/OpenMapPage.tsx'] },
  'components/maps/figures/FigureWindow.tsx': { area: 'maps.late', by: ['components/maps/OpenMapPage.tsx'] },
  'components/maps/figures/FightBar.tsx': { area: 'maps.late', by: ['components/maps/OpenMapPage.tsx'] },
  'components/maps/roads/RoadBar.tsx': { area: 'maps.late', by: ['components/maps/OpenMapPage.tsx'] },
  'components/maps/roads/RoadLayer.tsx': { area: 'maps.late', by: ['components/maps/OpenMapPage.tsx'] },
  'components/maps/fog/FogDialog.tsx': { area: 'maps.late', by: ['components/maps/OpenMapPage.tsx', 'components/maps/fog/FogPage.tsx'] },
  'components/maps/figures/FigureLayer.tsx': { area: 'maps.late', by: ['components/maps/OpenMapPage.tsx', 'components/maps/fog/FogPage.tsx'], inside: ['components/maps/figures/FightBar.tsx', 'components/maps/figures/FigurePanel.tsx', 'components/maps/figures/FigureWindow.tsx', 'components/maps/figures/useFigures.ts'] },
  'components/maps/figures/FigureFace.tsx': { area: 'maps.late', by: ['components/maps/figures/PutOnMapDialog.tsx'], inside: ['components/maps/figures/FightBar.tsx', 'components/maps/figures/FigureLayer.tsx', 'components/maps/figures/FigurePanel.tsx', 'components/maps/figures/FigureWindow.tsx'] },
  'components/presentation/ParchmentPicture.tsx': {
    area: 'table',
    by: ['components/presentation/PictureForm.tsx', 'components/presentation/PictureCard.tsx', 'components/presentation/AlbumStack.tsx', 'components/presentation/RowPicture.tsx', 'components/presentation/StageView.tsx', 'components/presentation/TodayDialog.tsx'],
  },
  // Parts of the running pursuit, which loads its styles with itself
  'components/encounters/PursuitTrack.tsx': { area: 'chase.late', by: ['components/encounters/PursuitView.tsx'], inside: ['components/encounters/PursuitTurn.tsx'] },
  'components/encounters/PursuitTurn.tsx': { area: 'chase.late', by: ['components/encounters/PursuitView.tsx'] },
  'components/encounters/PursuitAttack.tsx': { area: 'chase.late', by: [], inside: ['components/encounters/PursuitTurn.tsx'] },
  'components/encounters/PursuitComplication.tsx': { area: 'chase.late', by: [], inside: ['components/encounters/PursuitClosing.tsx'] },
  'components/encounters/PursuitCaught.tsx': { area: 'chase.late', by: ['components/encounters/PursuitView.tsx'] },
  'components/encounters/PursuitClosing.tsx': { area: 'chase.late', by: ['components/encounters/PursuitView.tsx'] },
  'components/encounters/PursuitDecided.tsx': { area: 'chase.late', by: ['components/encounters/PursuitView.tsx'] },
  'components/encounters/PursuitIdea.tsx': { area: 'chase.late', by: ['components/encounters/PursuitView.tsx'] },
  'components/encounters/PursuitPassing.tsx': { area: 'chase.late', by: ['components/encounters/PursuitView.tsx'] },
  'components/encounters/PursuitHurdle.tsx': { area: 'chase.late', by: [], inside: ['components/encounters/PursuitTurn.tsx'] },
  'components/maps/MapZoom.tsx': { area: 'maps.late', by: [], inside: ['components/maps/MapView.tsx', 'components/maps/draw/DrawCanvas.tsx', 'components/presentation/MapNames.tsx'] },
  'components/presentation/MapNames.tsx': { area: 'maps.late', by: ['components/presentation/MapChoice.tsx', 'components/presentation/MapStage.tsx'] },
  'components/maps/draw/DrawCanvas.tsx': { area: ['maps.late', 'map-drawing.late', 'collab'], by: ['components/maps/draw/DrawPage.tsx'] },
  'components/maps/draw/Swatches.tsx': { area: 'map-drawing.late', by: ['components/maps/draw/DrawingDialog.tsx'], inside: ['components/maps/draw/DrawPanel.tsx'] },
  'components/maps/draw/FinishPage.tsx': { area: ['maps.late', 'map-drawing.late'], by: ['components/maps/draw/DrawPage.tsx'] },
  'components/maps/draw/Switches.tsx': { area: 'map-drawing.late', by: [], inside: ['DrawPanel', 'ObjectFields', 'PlaceFields'].map((name) => `components/maps/draw/${name}.tsx`) },
  'components/maps/draw/ObjectFields.tsx': { area: 'map-drawing.late', by: [], inside: ['components/maps/draw/DrawPanel.tsx'] },
  'components/base/CollabAvatars.tsx': { area: 'collab', by: ['components/maps/draw/DrawPage.tsx', 'components/planning/LivePlanText.tsx'] },
  'components/campaign/workspace/SessionProgress.tsx': { area: 'session-clock.late', by: ['components/campaign/workspace/SessionClock.tsx'] },
  // The sheet of a commoner loads with its styles; every page names a mention, whose window may show one
  'components/character/CharacterSheetView.tsx': {
    area: 'sheet',
    by: ['character/PremadeGallery', 'character/sheet/AbilitiesTab', 'character/wizard/CharacterWizard', 'character/wizard/SoFar', 'content/CommonerSheet', 'content/wizard/CommonerSheet'].map((name) => `components/${name}.tsx`),
  },
  // Parts of the spells tab, which loads its styles with itself
  'components/character/sheet/SpellCasting.tsx': { area: 'spellbook.late', by: ['components/character/sheet/SpellbookTab.tsx'] },
  'components/character/sheet/SpellFilterBar.tsx': { area: 'spellbook.late', by: ['components/character/sheet/SpellbookTab.tsx'], inside: ['components/character/sheet/SpellPreparePanel.tsx'] },
  'components/character/sheet/ConsumablesDialog.tsx': { area: 'inventory.late', by: ['components/character/sheet/InventoryTab.tsx'] },
  'components/character/sheet/ItemCards.tsx': { area: 'inventory.late', by: ['components/character/sheet/InventoryTab.tsx'], inside: ['components/character/sheet/ItemWindow.tsx', 'components/character/sheet/PaperDoll.tsx'] },
  'components/character/sheet/ItemWindow.tsx': { area: 'inventory.late', by: ['components/character/sheet/InventoryTab.tsx'] },
  'components/character/sheet/NeedsBars.tsx': { area: 'inventory.late', by: ['components/character/sheet/InventoryTab.tsx'], inside: ['components/character/sheet/ItemWindow.tsx'] },
  'components/character/sheet/PackWindow.tsx': { area: 'inventory.late', by: [], inside: ['components/character/sheet/PacksPanel.tsx'] },
  'components/character/sheet/PacksPanel.tsx': { area: 'inventory.late', by: ['components/character/sheet/InventoryTab.tsx'], inside: ['components/character/sheet/PackWindow.tsx'] },
  'components/character/sheet/PaperDoll.tsx': { area: 'inventory.late', by: ['components/character/sheet/InventoryTab.tsx'], inside: ['components/character/sheet/PacksPanel.tsx', 'components/character/sheet/SlotDialog.tsx', 'components/character/sheet/ConsumablesDialog.tsx'] },
  'components/character/sheet/SlotDialog.tsx': { area: 'inventory.late', by: [], inside: ['components/character/sheet/PaperDoll.tsx'] },
  'components/character/sheet/WaitingRequests.tsx': { area: 'inventory.late', by: ['components/character/sheet/InventoryTab.tsx'] },
  // The rest of the group stands in one window, which loads its styles with itself
  'components/rests/RestPreparing.tsx': { area: 'rest.late', by: ['components/rests/RestWindow.tsx'] },
  'components/rests/RestPassing.tsx': { area: 'rest.late', by: ['components/rests/RestWindow.tsx'] },
  'components/rests/RestRecovery.tsx': { area: 'rest.late', by: ['components/rests/RestWindow.tsx'] },
  'components/rests/RestRoster.tsx': { area: 'rest.late', by: ['components/rests/RestWindow.tsx'] },
  'components/rests/TimeQuestion.tsx': { area: 'rest.late', by: ['components/rests/GameTime.tsx', 'components/rests/RestWindow.tsx'], inside: ['components/rests/RestPreparing.tsx'] },
  'components/rests/DayBar.tsx': { area: 'rest.late', by: ['components/rests/GameTime.tsx'], inside: ['components/rests/RestPreparing.tsx'] },
  'components/rests/RestList.tsx': { area: 'rest.late', by: [], inside: ['components/rests/RestPreparing.tsx', 'components/rests/RestRoster.tsx'] },
  'components/rests/RestSetting.tsx': { area: 'rest.late', by: [], inside: ['components/rests/RestPreparing.tsx'] },
  'components/rests/HitPointRise.tsx': { area: 'rest.late', by: [], inside: ['components/rests/RestPassing.tsx', 'components/rests/RestRecovery.tsx'] },
  'components/world/RankTree.tsx': { area: 'world.late', by: ['components/world/WorldEntry.tsx'] },
  'components/world/WorldBranch.tsx': { area: 'world-tree.late', by: ['components/world/WorldTree.tsx'] },
  // The character sheet shows documents that load later
  'components/codex/Veil.tsx': {
    area: 'writing',
    by: ['components/codex/WikiDocView.tsx', 'components/codex/WikiGallery.tsx'],
    inside: ['components/mentions/mentions.tsx'],
  },
  'components/mentions/mentions.tsx': {
    area: 'writing',
    by: ['components/campaign/cockpit/CockpitNotes.tsx', 'components/documents/DocumentsApp.tsx', 'components/documents/PaperTray.tsx', 'components/journal/JournalApp.tsx', 'components/mentions/MentionField.tsx', 'components/mentions/MentionTextEditor.tsx', 'components/quests/QuestsApp.tsx', 'components/shops/ShopPaperReader.tsx'],
    inside: ['components/documents/DocumentPaper.tsx', 'components/documents/DocumentPassages.tsx', 'components/documents/HardWriting.tsx', 'components/journal/JournalComments.tsx', 'components/quests/QuestDetails.tsx', 'components/quests/QuestPage.tsx'],
  },
};

const areasOf = (area: string | readonly string[] | undefined): readonly string[] => (area === undefined ? [] : typeof area === 'string' ? [area] : area);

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
  // paint.css comes with global.css
  const everywhere = new Set([...classesOf('global'), ...classesOf('paint')]);
  const sources = components.map((path) => ({ path, source: readFileSync(join(SRC, path), 'utf8') }));
  const byPath = new Map(sources.map(({ path, source }) => [path, source]));

  /** Who shows a component, also by a later import */
  const shownBy = new Map<string, string[]>();
  for (const { path, source } of sources) {
    for (const [, target] of source.matchAll(/(?:from |import\()'(\.{1,2}\/[^']+)'/g)) {
      const file = posix.join(posix.dirname(path), target);
      for (const found of [file, `${file}.tsx`, `${file}.ts`]) if (byPath.has(found)) shownBy.set(found, [...(shownBy.get(found) ?? []), path]);
    }
  }
  /** Ways from a component up to a page on which nobody brings the area's styles */
  function unstyled(path: string, area: string, way: readonly string[] = []): string[] {
    const source = byPath.get(path) ?? '';
    if (brings(path, source, area) || way.includes(path)) return [];
    const here = [...way, path];
    const users = shownBy.get(path) ?? [];
    return users.length === 0 ? [here.join(' < ')] : users.flatMap((user) => unstyled(user, area, here));
  }

  it.each(AREAS)('%s.css is imported by every component that uses its classes', (area) => {
    // A class of another area that only a stronger variant names here belongs to that area
    const elsewhere = new Set(AREAS.filter((other) => other !== area).flatMap((other) => definedIn(other)));
    const own = [...classesOf(area)].filter((name) => !everywhere.has(name) && !elsewhere.has(name));
    expect(own.length).toBeGreaterThan(0);
    const missing = sources.filter(({ path, source }) => own.some(named(source)) && !areasOf(BROUGHT_BY[path]?.area).includes(area) && !brings(path, source, area)).map(({ path }) => path);
    expect(missing).toEqual([]);
  });

  it.each(Object.entries(BROUGHT_BY))('%s is shown only by components that bring its styles', (path, { area, by, inside = [] }) => {
    const [folder, name] = [posix.dirname(path), posix.basename(path, '.tsx')];
    const users = sources.filter((other) => other.source.includes(`/${posix.basename(folder)}/${name}'`) || (posix.dirname(other.path) === folder && other.source.includes(`'./${name}'`)) || (shownBy.get(path) ?? []).includes(other.path));
    expect(users.map((user) => user.path).sort()).toEqual([...by, ...inside].sort());
    for (const user of users.filter((user) => by.includes(user.path))) expect(areasOf(area).every((one) => brings(user.path, user.source, one)), user.path).toBe(true);
    // Parts of `inside` bring nothing: whoever shows them, up to the page, has to
    const without = inside.flatMap((part) => areasOf(area).flatMap((one) => unstyled(part, one)));
    expect(without).toEqual([]);
  });

  it('gives the history of fights the styles of the end screen it shows', () => {
    // A part inside another one: `later` asks only the outer one for its styles
    expect(readFileSync(join(SRC, 'components/encounters/FightHistory.tsx'), 'utf8')).toContain("export { styles } from './EncounterSummary'");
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
