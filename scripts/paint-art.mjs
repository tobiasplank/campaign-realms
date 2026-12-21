/**
 * Paints default artwork with an image model through OpenRouter (plan
 * documentation/20261220_plan_session_and_sheet_polish.md, phase 8).
 *
 *   node --env-file-if-exists=.env scripts/paint-art.mjs [--out <dir>] [--resolution 2K] [--ref <id> [--faithful]] <id> [<id> ...]
 *
 * The prompt of each id comes from documentation/20261220_bildprompts_phase6.md
 * (section "## `<id>.png`", or --prompt for a trial), the aspect ratio from the slot's kind in
 * src/lib/art/catalog.mjs. Pictures go to art-source/<id>.png (gitignored) or
 * to --out for previews; "pnpm art" builds them afterwards, and every picture
 * is looked at before it is used ([LEGAL-1]). --ref sends an already painted
 * original as a style reference; with --faithful it repaints that original
 * itself at a higher resolution (same motif and composition). An id ending in "-light" without its own
 * prompt repaints the slot's dark original as the light mode version.
 *
 * The API key is read from OPENROUTER_API_KEY and never printed. Every call's
 * cost is added to art-source/spend.json; a call is refused once the total
 * reaches ART_BUDGET_USD (default 19, below the 20 USD limit of 2026-12-21).
 * Only the brief's prompts are sent, never user or project data ([WORK-4]).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ART_CATALOG } from '../src/lib/art/catalog.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MODEL = 'google/gemini-nano-banana-3';
const ENDPOINT = 'https://openrouter.ai/api/v1/images';
const PROMPTS = resolve(root, 'documentation/20261220_bildprompts_phase6.md');
const SPEND = resolve(root, 'art-source/spend.json');
const BUDGET = Number(process.env.ART_BUDGET_USD ?? 19);

/** Aspect ratio per kind; 12:5 banners use the nearest ratio the model has (21:9) */
const RATIO = { scene: '3:2', banner: '21:9', empty: '4:3', square: '1:1', event: '16:9' };

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(name);
  if (at < 0) return fallback;
  const [, value] = args.splice(at, 2);
  return value;
};
const out = resolve(root, option('--out', 'art-source'));
const resolution = option('--resolution', '2K');
const ref = option('--ref', null);
/** Repaints an original at a higher resolution, keeping it as it is (--ref names the original) */
const faithful = args.includes('--faithful');
if (faithful) args.splice(args.indexOf('--faithful'), 1);
/** Trial prompts (previews of a new style) before they go into the prompt document */
const custom = option('--prompt', null);
const ids = args;

const key = process.env.OPENROUTER_API_KEY;
if (!key) throw new Error('OPENROUTER_API_KEY is not set');
if (ids.length === 0) throw new Error('No artwork id given');

const kinds = new Map(ART_CATALOG);
const text = readFileSync(PROMPTS, 'utf8');
/** Light versions repaint the dark original of their slot for a parchment page */
const LIGHT = ' Repaint the attached painting as a light version for a light parchment-coloured page: keep exactly the same objects, composition, perspective, brushwork and level of detail, but every edge and the surroundings fade into soft warm ivory and cream parchment tones instead of darkness, gentle daylight, airy and bright, soft shadows in warm grey, sepia and umber, no black areas and no dark vignette. The subject keeps its warm colours. No text, no letters, no numbers, no runes or symbols that read as writing anywhere, no logos, no frame, no border, no watermark.';

function promptOf(id) {
  if (custom) return custom;
  if (id.endsWith('-light') && !text.includes('## `' + id + '.png`')) return LIGHT.trim();
  const match = text.match(new RegExp('^## `' + id + '\\.png`\\n\\n([\\s\\S]+?)(?=\\n## |$)', 'm'));
  if (!match) throw new Error(`No prompt for ${id}`);
  return match[1].trim();
}

function reference(id) {
  for (const ext of ['png', 'jpg', 'jpeg', 'webp']) {
    const file = resolve(root, `art-source/${id}.${ext}`);
    if (existsSync(file)) return `data:image/${ext === 'jpg' ? 'jpeg' : ext};base64,${readFileSync(file).toString('base64')}`;
  }
  throw new Error(`No original for reference ${id}`);
}

const spend = existsSync(SPEND) ? JSON.parse(readFileSync(SPEND, 'utf8')) : { total: 0, calls: [] };
mkdirSync(out, { recursive: true });

for (const id of ids) {
  const kind = kinds.get(id);
  if (!kind) throw new Error(`Unknown artwork id ${id}`);
  if (spend.total >= BUDGET) throw new Error(`Budget reached: ${spend.total.toFixed(3)} of ${BUDGET} USD`);
  const light = !custom && id.endsWith('-light') && !text.includes('## `' + id + '.png`');
  const source = light ? id.replace(/-light$/, '') : ref;
  const prompt = light
    ? promptOf(id)
    : ref && faithful
    ? `Repaint the attached painting at a higher resolution: keep exactly the same motif, composition, perspective, colours, light and brushwork, add fine painterly detail where it was blurred, change nothing else. ${promptOf(id)}`
    : ref
    ? `${promptOf(id)} Use the attached picture only as a reference for the painting style, brushwork, palette and level of detail; paint a completely new scene with the content described above.`
    : promptOf(id);
  const body = {
    model: MODEL,
    prompt,
    n: 1,
    aspect_ratio: RATIO[kind],
    resolution,
    response_format: 'b64_json',
    ...(source ? { input_references: [{ type: 'image_url', image_url: { url: reference(source) } }] } : {}),
  };
  const response = await globalThis.fetch(ENDPOINT, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const answer = await response.json().catch(() => null);
  if (!response.ok || !answer?.data?.[0]?.b64_json) {
    console.error(`${id}: failed with status ${response.status}`, answer?.error?.message ?? '');
    process.exitCode = 1;
    continue;
  }
  const cost = Number(answer.usage?.cost ?? 0);
  spend.total += cost;
  spend.calls.push({ id, kind, resolution, ref: source, cost, at: new Date().toISOString() });
  writeFileSync(SPEND, JSON.stringify(spend, null, 2));
  const type = answer.data[0].media_type?.split('/')[1] ?? 'png';
  const file = resolve(out, `${id}.${type === 'jpeg' ? 'jpg' : type}`);
  writeFileSync(file, Buffer.from(answer.data[0].b64_json, 'base64'));
  console.log(`${id}: ${file} (${RATIO[kind]}, ${resolution}, ${cost.toFixed(4)} USD, total ${spend.total.toFixed(4)} USD)`);
}
