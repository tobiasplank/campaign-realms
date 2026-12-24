/** Small picture of a map for the overview: its coarsest tile, loaded once it is seen */
import { useEffect, useRef } from 'react';
import type { MapPicture } from '../../lib/maps/map';
import { levelCount } from '../../lib/maps/tiles';
import { openTilePictures, type TilePictures } from '../../lib/maps/view/tilePictures';
import '../../styles/maps.css';

export default function MapPreview({ picture }: { picture: MapPicture }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const shown = useRef(picture);
  // A reload brings an equal picture as a new object; a changed one has a new key
  if (shown.current.key !== picture.key) shown.current = picture;
  const current = shown.current;
  useEffect(() => {
    const surface = canvas.current;
    if (!surface) return;
    let tiles: TilePictures | null = null;
    const whole = { level: levelCount(current) - 1, x: 0, y: 0 };
    const draw = () => {
      const bitmap = tiles?.get(whole);
      if (!bitmap) return;
      surface.width = bitmap.width;
      surface.height = bitmap.height;
      surface.getContext('2d')?.drawImage(bitmap, 0, 0);
      tiles?.close();
    };
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      tiles = openTilePictures(current, { onChange: draw, onProblem: () => undefined, kept: 1 });
      tiles.want([whole]);
    });
    observer.observe(surface);
    return () => {
      observer.disconnect();
      tiles?.close();
    };
  }, [current]);
  return <canvas ref={canvas} className="realm-map-card__picture" aria-hidden="true" />;
}
