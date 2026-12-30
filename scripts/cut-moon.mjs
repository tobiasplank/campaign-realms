/**
 * Cuts the painted moon of the shared rest (src/components/rests/) out of our
 * own painting `auth-tower`: a round piece with a soft edge.
 * Run again after a new painting of that slot: node scripts/cut-moon.mjs
 */
import sharp from 'sharp';

const SIZE = 280;
const FRAME = { left: 968, top: 232, width: SIZE, height: SIZE };
const edge = Buffer.from(
  `<svg width="${SIZE}" height="${SIZE}"><defs><radialGradient id="e"><stop offset=".94" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs><circle cx="50%" cy="50%" r="49%" fill="url(#e)"/></svg>`,
);

await sharp('public/art/auth-tower-2800.webp')
  .extract(FRAME)
  .ensureAlpha()
  .composite([{ input: edge, blend: 'dest-in' }])
  .webp({ quality: 88 })
  .toFile('src/styles/paint/moon.webp');
