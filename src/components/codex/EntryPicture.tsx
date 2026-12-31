/**
 * The small picture of an entry in lists and folders (world register, wiki):
 * its own, otherwise the sign of its kind. It loads only once it is scrolled
 * to: a town may hold a hundred persons.
 */
import { useEffect, useRef, useState } from 'react';
import Icon, { type IconName } from '../base/Icon';
import { useWikiImage } from './useWikiImage';
import type { WikiImage } from '../../lib/wiki/images';
import '../../styles/world.css';

interface EntryPictureProps {
  image: WikiImage | null;
  sign: IconName;
  /** Organizations stand on the color of the theme */
  group?: boolean;
  large?: boolean;
}

export default function EntryPicture({ image, sign, group = false, large = false }: EntryPictureProps) {
  const frame = useRef<HTMLSpanElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!frame.current) return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      setSeen(true);
    });
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);
  const url = useWikiImage(seen ? image : null);
  return (
    <span ref={frame} className={`realm-world-pic ${large ? 'realm-world-pic--large' : ''}`} data-sign={url ? undefined : group ? 'group' : 'other'}>
      {url ? <img src={url} alt="" decoding="async" className="h-full w-full object-cover" /> : <Icon name={sign} />}
    </span>
  );
}
