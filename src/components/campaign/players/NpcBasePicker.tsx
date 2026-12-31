/**
 * What the stat block of an NPC starts from (plan
 * 20261229_plan_npc_like_characters.md, phase 3): search and sources over the
 * stat blocks to copy, or an empty start. A file of its own, only new values
 * show it.
 */
import { useMemo, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import PictureRow from '../../base/PictureRow';
import SearchField from '../../base/SearchField';
import PortraitImage from '../../character/PortraitImage';
import { formatChallengeRating } from '../../content/statBlockLines';
import { searchable } from '../../../lib/ui/searchable';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/npcs';
import { monsterArt } from '../../../lib/art';
import { cropStyle } from '../../../lib/images/crop';
import type { StatBlockCopy } from '../../../lib/npcs/given';
import type { StatBlockSource } from '../../../lib/npcs/statBlock';
import type { Candidate, CandidatePicture } from '../../../lib/npcs/statBlockSources';
import { artPicturePath } from '../../../lib/srd/pictureKinds';
import { useSrdPicture } from '../../../lib/srd/useSrdPicture';
import { formatMessage } from '../../../lib/ui/format';

const RESULT_LIMIT = 30;
/** What belongs to the campaign comes first */
const SOURCES = ['npc', 'creature', 'commoner', 'srd'] as const satisfies readonly Candidate['source'][];

export default function NpcBasePicker({
  candidates,
  chosen,
  lang,
  dictionary,
  onPick,
  onEmpty,
}: {
  candidates: Candidate[];
  /** What the values start from now; without a label from nothing */
  chosen: { source: StatBlockSource; label: string | null } | null;
  lang: string;
  dictionary: TranslationDictionary;
  onPick: (candidate: Candidate, block: StatBlockCopy) => void;
  onEmpty: () => void;
}) {
  const s = dictionary.npcs.statBlock;
  const [query, setQuery] = useState('');
  const [source, setSource] = useState<Candidate['source'] | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const collator = useMemo(() => new Intl.Collator(lang), [lang]);
  const sources = SOURCES.filter((entry) => candidates.some((candidate) => candidate.source === entry));

  const results = useMemo(() => {
    const needle = searchable(query.trim());
    return candidates
      .filter((candidate) => (!source || candidate.source === source) && (!needle || candidate.names.some((name) => searchable(name).includes(needle))))
      .sort((a, b) => SOURCES.indexOf(a.source) - SOURCES.indexOf(b.source) || collator.compare(a.label, b.label))
      .slice(0, RESULT_LIMIT);
  }, [candidates, query, source, collator]);

  const pick = async (candidate: Candidate) => {
    setLoading(candidate.key);
    setFailed(false);
    try {
      const block = await candidate.load();
      if (!block) throw new Error('stat block missing');
      onPick(candidate, block);
    } catch (err) {
      console.error('[npc stat block] Loading the stat block failed:', err);
      setFailed(true);
    } finally {
      setLoading(null);
    }
  };

  const filter = (id: Candidate['source'] | null, label: string) => (
    <button key={id ?? 'all'} type="button" className="realm-chip" aria-pressed={source === id} onClick={() => setSource(id)}>
      {label}
    </button>
  );
  return (
    <div className="space-y-4">
      <SearchField label={s.search} value={query} onChange={setQuery} placeholder={s.searchPlaceholder} clearLabel={dictionary.ui.clearSearch} />
      {sources.length > 1 && (
        <div role="group" aria-label={s.sourceLabel} className="flex flex-wrap items-center gap-x-2">
          {filter(null, s.allSources)}
          {sources.map((entry) => filter(entry, s.sourceNames[entry]))}
        </div>
      )}
      {failed && <Alert tone="danger">{s.loadFailed}</Alert>}
      {results.length === 0 ? (
        <p className="text-sm text-fg-secondary">{s.noResults}</p>
      ) : (
        <ul className="realm-surface realm-list-rule realm-picture-rows" aria-label={s.results}>
          {results.map((candidate) => {
            const current = chosen?.source === candidate.source && chosen.label === candidate.label;
            return (
              <PictureRow
                key={candidate.key}
                picture={<Picture picture={candidate.picture} />}
                name={current ? <span className="realm-chosen inline-block pb-1.5">{candidate.label}</span> : candidate.label}
                detail={[s.sources[candidate.source], candidate.challengeRating !== null && formatMessage(s.cr, { cr: formatChallengeRating(candidate.challengeRating) })].filter(Boolean).join(', ')}
                current={current}
                onOpen={() => {
                  if (loading === null) void pick(candidate);
                }}
                end={loading === candidate.key ? <Icon name="loader" className="animate-spin text-accent" /> : current ? <Icon name="check" className="text-xl text-fg-secondary" /> : undefined}
              />
            );
          })}
        </ul>
      )}
      <div className="flex flex-col items-center gap-1 text-center">
        <Button variant="ghost" onClick={onEmpty}>
          {s.startEmpty}
        </Button>
        <p className="text-sm text-fg-secondary" aria-live="polite">
          {chosen ? formatMessage(s.current, { name: chosen.label ?? s.sources.new }) : s.nothingYet}
        </p>
      </div>
      <p className="text-sm text-fg-secondary">{s.copyNote}</p>
    </div>
  );
}

function Picture({ picture: { portrait, srd, creatureType } }: { picture: CandidatePicture }) {
  const art = srd ? null : monsterArt(creatureType);
  const srdUrl = useSrdPicture('monster', srd?.path);
  const artUrl = useSrdPicture('art', art && artPicturePath(art));
  const url = srdUrl ?? artUrl;
  if (portrait || !url) return <PortraitImage portrait={portrait ?? null} alt="" className="realm-picture-rows__picture" />;
  return (
    <span className="realm-picture-rows__picture overflow-hidden">
      <img src={url} alt="" className="h-full w-full object-cover" style={cropStyle(srd?.crops?.avatar)} />
    </span>
  );
}
