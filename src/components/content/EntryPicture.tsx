/**
 * The picture beside the title where a library entry or a mention opens: a
 * spell's own one, or the symbol of its school. Nothing for other kinds yet.
 * The pictures are asked for with every entry, whatever its kind, so the
 * request never tells that a text mentions a spell ([SEC-1]).
 */
import { useEffect, useState } from 'react';
import SpellPicture from '../character/SpellPicture';
import { parseContentRef, toSpellSchool, type SpellSchool } from '../../lib/srd/content';
import { srdEntry } from '../../lib/srd/entries';
import { useSrdPictures } from '../../lib/srd/useSrdPicture';
import type { ResolvedEntry } from '../../lib/campaignContent/resolve';

interface EntryPictureProps {
  entry: Pick<ResolvedEntry, 'kind' | 'srdKey'>;
  /** Decrypted data of campaign entries and variants: they name their school themselves */
  data?: Record<string, unknown>;
}

export default function EntryPicture({ entry, data }: EntryPictureProps) {
  useSrdPictures('spell');
  const spell = entry.kind === 'spell';
  const srdKey = spell ? entry.srdKey : undefined;
  const [found, setFound] = useState<{ key: string; school: SpellSchool | null; image?: unknown } | null>(null);
  useEffect(() => {
    const ref = srdKey ? parseContentRef(srdKey) : null;
    if (!srdKey || ref?.source !== 'srd') return;
    let active = true;
    srdEntry('spell', ref.slug)
      .then((loaded) => active && loaded && setFound({ key: srdKey, school: toSpellSchool(loaded.data.school), image: loaded.image }))
      // The details below load the same file and say what failed
      .catch((err: unknown) => console.error('[content] Loading the picture of an entry failed:', err));
    return () => {
      active = false;
    };
  }, [srdKey]);
  const srd = found && found.key === srdKey ? found : null;
  const school = toSpellSchool(data?.school) ?? srd?.school;
  return spell && school ? <SpellPicture spell={{ data: { school }, image: srd?.image }} /> : null;
}
