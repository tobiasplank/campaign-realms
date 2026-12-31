/**
 * Catalog of the default artwork slots (plan 20261220, phase 8): every id a
 * painted picture may fill, with its kind. "pnpm art" (scripts/build-art.mjs)
 * builds only the ids with a painted original in art-source/<id>.(png|jpg|jpeg|webp)
 * and writes both the catalog and the painted ones to manifest.generated.ts.
 *
 * Ids are English, lower case, words joined by "-" (numbers allowed), and every
 * word is in ART_WORDS, so no id in another language slips in
 * (src/lib/__tests__/art.test.ts).
 */

const list = (kind, ids) => ids.map((id) => [id, kind]);

export const CLASSES = ['barbarian', 'bard', 'cleric', 'druid', 'fighter', 'monk', 'paladin', 'ranger', 'rogue', 'sorcerer', 'warlock', 'wizard'];
// SRD 5.2.1 species plus the two SRD 5.1 species (slugs srd51-half-elf, srd51-half-orc)
export const SPECIES = ['dragonborn', 'dwarf', 'elf', 'gnome', 'goliath', 'halfling', 'human', 'orc', 'tiefling', 'half-elf', 'half-orc'];
export const MONSTER_TYPES = ['aberration', 'beast', 'celestial', 'construct', 'dragon', 'elemental', 'fey', 'fiend', 'giant', 'humanoid', 'monstrosity', 'ooze', 'plant', 'undead'];
export const EMPTY = ['campaigns', 'characters', 'encounters', 'quests', 'wiki', 'journal', 'invite', 'world', 'shops', 'planning', 'companions'];
export const BANNERS = ['forest', 'coast', 'mountains', 'city', 'underdark', 'desert', 'ice', 'village', 'outpost', 'indoors', 'swamp', 'road', 'market'];
/** Banners with a second painting for the light mode (`banner-<name>-light`); <Artwork> shows the one of the current mode */
export const LIGHT_BANNERS = ['market'];

/** Header pictures of whole areas (plan 20261230_plan_redesign_foundation.md): a calm left third for the heading, the main motif right of the middle */
export const PLACES = ['hearth', 'map-table', 'notice-board', 'writing-desk', 'letters', 'library', 'game-table', 'shop', 'easel', 'study', 'observatory'];

/** Id and kind of every slot, in the order of the brief */
export const ART_CATALOG = [
  ...list('scene', ['auth-tower', 'auth-tavern', 'auth-camp', 'auth-gate']),
  ...list('banner', BANNERS.map((name) => `banner-${name}`)),
  ...list('banner', LIGHT_BANNERS.map((name) => `banner-${name}-light`)),
  ...list('empty', EMPTY.map((name) => `empty-${name}`)),
  // Light mode versions of the empty states: the same picture repainted for a parchment page
  ...list('empty', EMPTY.map((name) => `empty-${name}-light`)),
  ...list('square', [
    ...CLASSES.map((name) => `class-${name}`),
    ...SPECIES.map((name) => `species-${name}`),
    // Two more portraits per species, offered with the first as the character's portrait
    ...SPECIES.flatMap((name) => [`species-${name}-2`, `species-${name}-3`]),
    ...MONSTER_TYPES.map((name) => `monster-${name}`),
  ]),
  ...list('place', [...PLACES.map((name) => `place-${name}`), 'event-combat']),
  // The whole picture behind words (TableSign.tsx in src/components/presentation/)
  ...list('stage', ['place-empty-stage']),
  ...list('event', ['event-session', 'event-victory', 'event-defeat', 'event-escape', 'event-caught', 'event-ended', 'event-level-up', 'event-death', 'page-404', 'page-maintenance']),
];

/**
 * How a picture is cut. `trim`: share of every side that is painted paper
 * edge and goes, so the picture fills its area. `phone`: the square a phone
 * loads (HeadPicture.tsx); `x` is where it stands between the left (0) and the
 * right end (1), as object-position counts, `top` the share left out above
 * the motif, which would otherwise sit behind the heading.
 */
export const ART_FRAMING = {
  'place-hearth': { phone: { x: 0.65 } },
  'place-map-table': { phone: { x: 0.7 } },
  'place-notice-board': { phone: { x: 0.76 } },
  'place-writing-desk': { phone: { x: 0.75 } },
  'place-letters': { phone: { x: 0.68 } },
  'place-library': { phone: { x: 0.65 } },
  'place-game-table': { phone: { x: 0.74 } },
  'place-shop': { phone: { x: 0.7 } },
  'place-easel': { phone: { x: 0.64 } },
  'place-study': { phone: { x: 0.78 } },
  'place-observatory': { phone: { x: 0.73 } },
  'event-combat': { phone: { x: 0.68, top: 0.14 } },
  'auth-tower': { phone: { x: 0.8 } },
  'auth-tavern': { phone: { x: 0.45 } },
  'auth-camp': { phone: { x: 0.5 } },
  'auth-gate': { phone: { x: 0.35 } },
  'banner-forest': { phone: { x: 0.7 } },
  'banner-coast': { phone: { x: 0.8 } },
  'banner-mountains': { phone: { x: 0.36 } },
  'banner-city': { phone: { x: 0.77 } },
  'banner-underdark': { phone: { x: 0.3 } },
  'banner-desert': { phone: { x: 0.33 } },
  'banner-ice': { phone: { x: 0.21 } },
  'banner-village': { phone: { x: 0.12 } },
  'banner-outpost': { phone: { x: 0.1 } },
  'banner-indoors': { phone: { x: 0.15 } },
  'banner-swamp': { phone: { x: 0.5 } },
  'banner-road': { phone: { x: 0.5 } },
  'banner-market': { phone: { x: 0.5 } },
  'banner-market-light': { phone: { x: 0.5 } },
  'event-victory': { trim: 0.1 },
  'event-ended': { trim: 0.1 },
  'event-death': { trim: 0.1 },
  'event-level-up': { trim: 0.1 },
  'event-escape': { trim: 0.07 },
  'event-defeat': { trim: 0.05 },
  'page-404': { trim: 0.08 },
};

/** The English words ids are made of */
export const ART_WORDS = [
  'auth', 'tower', 'tavern', 'camp', 'gate',
  'banner', ...BANNERS,
  'empty', ...EMPTY, 'light',
  'class', ...CLASSES,
  'species', ...new Set(SPECIES.flatMap((name) => name.split('-'))),
  'monster', ...MONSTER_TYPES,
  'event', 'session', 'combat', 'victory', 'defeat', 'escape', 'caught', 'ended', 'level', 'up', 'death',
  'page', 'maintenance',
  'place', 'stage', ...new Set(PLACES.flatMap((name) => name.split('-'))),
];

/**
 * Where each painted picture comes from ([ASSET-3], THIRD_PARTY_LICENSES.md
 * through scripts/generate-icons.mjs, which fails on a painted id without an
 * entry). A picture from a tool whose terms don't allow commercial use and
 * redistribution is not used.
 */
export const ART_ORIGINS = [
  {
    ids: ['auth-tower', 'auth-tavern', 'auth-camp', 'auth-gate'],
    tool: 'Google Gemini image model "Nano Banana 3" (model id gemini-nano-banana-3, labelled stable), through OpenRouter (google/gemini-nano-banana-3, endpoint version 20261208)',
    date: '2026-12-20',
    terms:
      'Gemini API Additional Terms of Service (effective 2026-03-23, https://aistudio.google.com/docs/terms): Google claims no ownership of generated content and does not restrict its commercial use; the user is responsible for its use. OpenRouter Terms of Service (last updated 2026-08-31, https://openrouter.ai/terms, section 6.1): output rights follow the model terms. Every image carries an invisible SynthID watermark. Checked 2026-12-21.',
  },
  {
    ids: ['banner-forest', 'banner-coast', 'banner-mountains', 'banner-city', 'banner-underdark', 'banner-desert', 'banner-ice'],
    tool: 'Google Gemini image model "Nano Banana 3" (model id gemini-nano-banana-3, labelled stable), through OpenRouter (google/gemini-nano-banana-3, endpoint version 20261208, images API at 2K with auth-tavern as style reference, scripts/paint-art.mjs)',
    date: '2026-12-21',
    terms:
      'Gemini API Additional Terms of Service (effective 2026-03-23, https://aistudio.google.com/docs/terms): Google claims no ownership of generated content and does not restrict its commercial use; the user is responsible for its use. OpenRouter Terms of Service (last updated 2026-08-31, https://openrouter.ai/terms, section 6.1): output rights follow the model terms. Every image carries an invisible SynthID watermark. Checked 2026-12-21.',
  },
  {
    // The kinds of places a pursuit runs through (src/lib/encounters/placeSurroundings.ts)
    ids: ['banner-village', 'banner-outpost', 'banner-indoors', 'banner-swamp', 'banner-road', 'banner-market', 'banner-market-light'],
    tool: 'Google Gemini image model "Nano Banana 3" (model id gemini-nano-banana-3, labelled stable), through OpenRouter (google/gemini-nano-banana-3, images API at 2K, impressionist landscape with a calm middle, scripts/paint-art.mjs)',
    date: '2026-12-24',
    terms:
      'Gemini API Additional Terms of Service (effective 2026-03-23, https://aistudio.google.com/docs/terms): Google claims no ownership of generated content and does not restrict its commercial use; the user is responsible for its use. OpenRouter Terms of Service (last updated 2026-08-31, https://openrouter.ai/terms, section 6.1): output rights follow the model terms. Every image carries an invisible SynthID watermark. Checked 2026-12-21.',
  },
  {
    ids: EMPTY.flatMap((name) => [`empty-${name}`, `empty-${name}-light`]),
    tool: 'Google Gemini image model "Nano Banana 3" (model id gemini-nano-banana-3, labelled stable), through OpenRouter (google/gemini-nano-banana-3, endpoint version 20261208, images API at 2K with auth-tavern as style reference (light versions: the dark original repainted), scripts/paint-art.mjs)',
    date: '2026-12-21',
    terms:
      'Gemini API Additional Terms of Service (effective 2026-03-23, https://aistudio.google.com/docs/terms): Google claims no ownership of generated content and does not restrict its commercial use; the user is responsible for its use. OpenRouter Terms of Service (last updated 2026-08-31, https://openrouter.ai/terms, section 6.1): output rights follow the model terms. Every image carries an invisible SynthID watermark. Checked 2026-12-21.',
  },
  {
    ids: CLASSES.map((name) => `class-${name}`),
    tool: 'Google Gemini image model "Nano Banana 3" (model id gemini-nano-banana-3, labelled stable), through OpenRouter (google/gemini-nano-banana-3, endpoint version 20261208, images API at 2K, white symbol on a watercolour wash, no style reference, scripts/paint-art.mjs)',
    date: '2026-12-21',
    terms:
      'Gemini API Additional Terms of Service (effective 2026-03-23, https://aistudio.google.com/docs/terms): Google claims no ownership of generated content and does not restrict its commercial use; the user is responsible for its use. OpenRouter Terms of Service (last updated 2026-08-31, https://openrouter.ai/terms, section 6.1): output rights follow the model terms. Every image carries an invisible SynthID watermark. Checked 2026-12-21.',
  },
  {
    ids: SPECIES.flatMap((name) => [`species-${name}`, `species-${name}-2`, `species-${name}-3`]),
    tool: 'Google Gemini image model "Nano Banana 3" (model id gemini-nano-banana-3, labelled stable), through OpenRouter (google/gemini-nano-banana-3, endpoint version 20261208, images API at 2K, impressionist front-view bust before a muted landscape, no style reference, scripts/paint-art.mjs)',
    date: '2026-12-21',
    terms:
      'Gemini API Additional Terms of Service (effective 2026-03-23, https://aistudio.google.com/docs/terms): Google claims no ownership of generated content and does not restrict its commercial use; the user is responsible for its use. OpenRouter Terms of Service (last updated 2026-08-31, https://openrouter.ai/terms, section 6.1): output rights follow the model terms. Every image carries an invisible SynthID watermark. Checked 2026-12-21.',
  },
  {
    ids: MONSTER_TYPES.map((name) => `monster-${name}`),
    tool: 'Google Gemini image model "Nano Banana 3" (model id gemini-nano-banana-3, labelled stable), through OpenRouter (google/gemini-nano-banana-3, endpoint version 20261208, images API at 2K, creature silhouette veiled in fog, one muted fog colour per creature type, no style reference, scripts/paint-art.mjs)',
    date: '2026-12-21',
    terms:
      'Gemini API Additional Terms of Service (effective 2026-03-23, https://aistudio.google.com/docs/terms): Google claims no ownership of generated content and does not restrict its commercial use; the user is responsible for its use. OpenRouter Terms of Service (last updated 2026-08-31, https://openrouter.ai/terms, section 6.1): output rights follow the model terms. Every image carries an invisible SynthID watermark. Checked 2026-12-21.',
  },
  {
    ids: ['event-session', 'event-victory', 'event-defeat', 'event-escape', 'event-ended', 'event-level-up', 'event-death', 'page-404', 'page-maintenance'],
    tool: 'Google Gemini image model "Nano Banana 3" (model id gemini-nano-banana-3, labelled stable), through OpenRouter (google/gemini-nano-banana-3, endpoint version 20261208, images API at 2K, loose impressionist plein air study in a muted mid-value palette with edges that fade out for the brush mask, no style reference, scripts/paint-art.mjs)',
    date: '2026-12-21',
    terms:
      'Gemini API Additional Terms of Service (effective 2026-03-23, https://aistudio.google.com/docs/terms): Google claims no ownership of generated content and does not restrict its commercial use; the user is responsible for its use. OpenRouter Terms of Service (last updated 2026-08-31, https://openrouter.ai/terms, section 6.1): output rights follow the model terms. Every image carries an invisible SynthID watermark. Checked 2026-12-21.',
  },
  {
    ids: ['event-caught'],
    tool: 'Google Gemini image model "Nano Banana 3" (model id gemini-nano-banana-3, labelled stable), through OpenRouter (google/gemini-nano-banana-3, images API at 2K, loose impressionist plein air study in a muted mid-value palette with edges that fade out for the brush mask, event-escape as style reference, then one edit of the painted picture that corrects the shackles and the background, scripts/paint-art.mjs)',
    date: '2026-12-24',
    terms:
      'Gemini API Additional Terms of Service (effective 2026-03-23, https://aistudio.google.com/docs/terms): Google claims no ownership of generated content and does not restrict its commercial use; the user is responsible for its use. OpenRouter Terms of Service (last updated 2026-08-31, https://openrouter.ai/terms, section 6.1): output rights follow the model terms. Every image carries an invisible SynthID watermark. Checked 2026-12-21.',
  },
  {
    ids: ['event-combat', ...PLACES.map((name) => `place-${name}`)],
    tool: 'Google Gemini image model "Nano Banana 3" (model id gemini-nano-banana-3, labelled stable), through OpenRouter (google/gemini-nano-banana-3, images API at 4K, impressionist oil painting in 21:9 with a calm left third, no paper edge; event-combat with its former picture as reference)',
    date: '2026-12-30',
    terms:
      'Gemini API Additional Terms of Service (effective 2026-03-23, https://aistudio.google.com/docs/terms): Google claims no ownership of generated content and does not restrict its commercial use; the user is responsible for its use. OpenRouter Terms of Service (last updated 2026-08-31, https://openrouter.ai/terms, section 6.1): output rights follow the model terms. Every image carries an invisible SynthID watermark. Checked 2026-12-21.',
  },
  {
    ids: ['place-empty-stage'],
    tool: 'Google Gemini image model "Nano Banana 3" (model id gemini-nano-banana-3, labelled stable), through OpenRouter (google/gemini-nano-banana-3, images API at 4K, impressionist oil painting in 16:9 with a calm upper middle, no paper edge)',
    date: '2026-12-31',
    terms:
      'Gemini API Additional Terms of Service (effective 2026-03-23, https://aistudio.google.com/docs/terms): Google claims no ownership of generated content and does not restrict its commercial use; the user is responsible for its use. OpenRouter Terms of Service (last updated 2026-08-31, https://openrouter.ai/terms, section 6.1): output rights follow the model terms. Every image carries an invisible SynthID watermark. Checked 2026-12-21.',
  },
];
