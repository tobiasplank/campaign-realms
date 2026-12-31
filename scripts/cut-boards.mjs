/**
 * Cuts the boards of the wooden sign on the abandoned stage (TableSign.tsx)
 * out of our own painting of the notice board: three beams of it, greyer and
 * darker so that they hang in the stage's light. Run again only when
 * `place-notice-board` is painted anew; its origin stands in the catalogue.
 */
import sharp from 'sharp';

/** Left, top, width and height in the built picture of 3840 */
const BOARDS = [
  { cut: [2191, 1039, 574, 69] },
  { cut: [2253, 555, 512, 52] },
  { cut: [2191, 1039, 574, 69], turn: 180 },
];

for (const [index, { cut, turn = 0 }] of BOARDS.entries()) {
  const [left, top, width, height] = cut;
  await sharp('public/art/place-notice-board-3840.avif')
    .extract({ left, top, width, height })
    .resize(900, 112, { fit: 'fill', kernel: 'lanczos3' })
    .rotate(turn)
    .modulate({ saturation: 0.62, brightness: 0.74 })
    .webp({ quality: 82, effort: 6 })
    .toFile(`src/styles/paint/board${index}.webp`);
}
