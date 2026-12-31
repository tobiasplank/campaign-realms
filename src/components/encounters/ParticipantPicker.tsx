/**
 * Adds participants to an encounter that is planned or runs (phase P5c): one
 * tab per source, a search and the first matches with their picture. Monsters
 * and creatures already there show their number; characters, NPCs and parties
 * take part once and are left out then.
 */
import { useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import NumberStepper from '../base/NumberStepper';
import PictureRow from '../base/PictureRow';
import SearchField from '../base/SearchField';
import Tabs from '../base/Tabs';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/encounters';
import '../../i18n/parts/vocabulary';
import { PARTICIPANT_COUNT_MAX, PARTICIPANT_SOURCES, type ParticipantSource, type PreparedParticipant } from '../../lib/encounters/prepared';
import { sourceKey, type SourceOption } from '../../lib/encounters/sources';
import { recordOf } from '../../lib/validate';
import { formatMessage } from '../../lib/ui/format';
import SourcePicture, { useSourceImages, type PictureSources } from './SourcePicture';
import styles from '../../styles/encounter-plan.late.css?url';
import '../../styles/fight.css';

export { styles };

const SHOWN = 30;

export interface ParticipantPickerProps extends PictureSources {
  dictionary: TranslationDictionary;
  options: Record<ParticipantSource, SourceOption[]>;
  /** `source:ref` of single participants already added */
  taken: ReadonlySet<string>;
  /** Nobody can be added right now */
  locked?: boolean;
  /** The encounter holds no more participants */
  full?: boolean;
  onAdd: (option: SourceOption) => void;
  /** What is there already of a monster or creature, to change its number here */
  counted?: { of: (option: SourceOption) => PreparedParticipant | undefined; onCount: (item: PreparedParticipant, count: number) => void; onRemove: (item: PreparedParticipant) => void };
  onOpen?: (option: SourceOption) => void;
}

export default function ParticipantPicker({ dictionary, options, taken, locked = false, full = false, onAdd, counted, onOpen, imagesFor, portraits, faceOf }: ParticipantPickerProps) {
  const t = dictionary.encounters;
  const types = recordOf(dictionary.vocabulary.creatureTypes);
  const [source, setSource] = useState<ParticipantSource>('srd');
  const [query, setQuery] = useState('');
  const matches = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    const inSource = (from: ParticipantSource) => options[from].filter((option) => !option.disabled && !taken.has(sourceKey(option.source, option.ref)) && (!needle || option.name.toLocaleLowerCase().includes(needle)));
    return { here: inSource(source), elsewhere: needle ? PARTICIPANT_SOURCES.filter((from) => from !== source && inSource(from).length > 0) : [] };
  }, [options, source, query, taken]);
  const shown = matches.here.slice(0, SHOWN);
  const images = useSourceImages(shown, imagesFor);

  const detailOf = (option: SourceOption) => {
    const type = option.creatureType ? types[option.creatureType] : undefined;
    return [option.detail && formatMessage(t.challengeValue, { cr: option.detail }), typeof type === 'string' ? type : null, option.edition === '5.1' ? dictionary.srdEntry.edition51 : null].filter(Boolean).join(', ');
  };

  return (
    <div className="realm-participant-picker">
      <Tabs tabs={PARTICIPANT_SOURCES.map((id) => ({ id, label: t.sources[id] }))} value={source} onChange={setSource} label={t.sourcesLabel} />
      <SearchField label={t.search} value={query} onChange={setQuery} placeholder={t.searchPlaceholder} clearLabel={dictionary.ui.clearSearch} hideLabel />
      {full && <Alert tone="info">{t.participantsFull}</Alert>}
      {shown.length === 0 ? (
        <p className="text-xs text-fg-secondary">{options[source].length === 0 ? t.sourceEmpty[source] : query.trim() ? t.noMatches : t.allIn}</p>
      ) : (
        <ul className="realm-surface realm-list-rule realm-picture-rows realm-count-rows realm-participant-picker__list">
          {shown.map((option) => {
            const item = counted?.of(option);
            return (
              <PictureRow
                key={option.ref}
                picture={<SourcePicture of={option} images={images} portraits={portraits} faceOf={faceOf} />}
                name={option.name}
                detail={detailOf(option) || undefined}
                onOpen={onOpen && (() => onOpen(option))}
                end={
                  counted && item ? (
                    <NumberStepper
                      value={item.count}
                      min={1}
                      max={PARTICIPANT_COUNT_MAX}
                      onChange={(count) => counted.onCount(item, count)}
                      label={formatMessage(t.countOf, { name: option.name })}
                      decreaseLabel={t.countLess}
                      increaseLabel={t.countMore}
                      remove={{ label: formatMessage(t.wizard.removeNamed, { name: option.name }), onRemove: () => counted.onRemove(item) }}
                    />
                  ) : (
                    <Button className="realm-btn--icon" icon="plus" disabled={locked || full} onClick={() => onAdd(option)} aria-label={formatMessage(t.wizard.addNamed, { name: option.name })} title={formatMessage(t.wizard.addNamed, { name: option.name })} />
                  )
                }
              />
            );
          })}
        </ul>
      )}
      {matches.here.length > SHOWN && <p className="text-2xs text-fg-secondary">{t.moreMatches}</p>}
      {matches.elsewhere.length > 0 && (
        <p className="flex flex-wrap items-center gap-x-3 text-xs text-fg-secondary">
          {t.foundElsewhere}
          {matches.elsewhere.map((from) => (
            <Button key={from} size="sm" onClick={() => setSource(from)}>
              {t.sources[from]}
            </Button>
          ))}
        </p>
      )}
    </div>
  );
}
