/**
 * Values before and after a level up, and what is new, as painted rows
 * (redesign, step 17): in the steps, beside them and in the summary.
 */
import { useState } from 'react';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/advancing';
import '../../../i18n/parts/base';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { DerivedFeature } from '../../../lib/rules/srd521/types';
import { formatMessage } from '../../../lib/ui/format';
import DetailDrawer from '../../base/DetailDrawer';
import Icon from '../../base/Icon';
import RulesText from '../../base/RulesText';
import { EntryNotice } from '../../content/SrdNotice';
import { featureDescription, featureName, type RulesLabels } from '../labels';
import { SCHOOL_ICONS } from '../schoolIcons';
import { optionPictures, thingPicture } from '../wizard/optionPictures';
import { isLong, type Gain, type ValueChange } from './gains';
import '../../../styles/level-up.css';

export function ValueRows({ rows, t }: { rows: readonly ValueChange[]; t: TranslationDictionary['levelUp'] }) {
  return (
    <dl className="realm-surface realm-list-rule realm-level-values">
      {rows.map(({ label, before, after }) => (
        <div key={label} data-long={isLong({ before, after }) || undefined}>
          <dt>{label}</dt>
          <dd>
            <span className="sr-only">{formatMessage(t.from, { before, after })}</span>
            <span aria-hidden="true">{before}</span>
            <Icon name="arrow-right" />
            <b aria-hidden="true">{after}</b>
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** The picture of what is new; null where it has none */
export function gainPicture({ entry }: Gain, content: RulesContent, pictured: boolean) {
  if (!entry) return null;
  if (entry.kind !== 'spell') return optionPictures(pictured, content, entry.kind, [entry.ref])?.(entry.ref) ?? null;
  const spell = content.get('spell', entry.ref);
  return pictured && spell ? thingPicture('spell', spell, SCHOOL_ICONS[spell.data.school]) : null;
}

interface GainRowsProps {
  gains: readonly Gain[];
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  pictured: boolean;
  /** All rows are of one kind the heading names */
  plain?: boolean;
}

/** Features open their rules text; what was picked has shown it before */
export function GainRows({ gains, content, labels, dictionary, pictured, plain = false }: GainRowsProps) {
  const [detail, setDetail] = useState<DerivedFeature | null>(null);
  const entry = detail && content.get(detail.source, detail.ref);
  return (
    <>
      <ul className="realm-surface realm-list-rule realm-level-gains">
        {gains.map((gain) => {
          const { feature } = gain;
          const words = (
            <>
              {gainPicture(gain, content, pictured)}
              <span className="min-w-0 flex-1">
                <span className={plain ? 'realm-level-gains__word' : 'realm-level-gains__name'}>{gain.name}</span>
                {!plain && <span className="realm-level-gains__kind">{gain.kind}</span>}
              </span>
            </>
          );
          return (
            <li key={gain.key}>
              {feature && featureDescription(feature, content, labels) ? (
                <button type="button" className="realm-level-gains__row" onClick={() => setDetail(feature)}>
                  {words}
                  <Icon name="chevron-right" className="text-fg-secondary" />
                </button>
              ) : (
                <span className="realm-level-gains__row">{words}</span>
              )}
            </li>
          );
        })}
      </ul>
      {detail && (
        <DetailDrawer open title={featureName(detail, content, labels)} onClose={() => setDetail(null)} closeLabel={dictionary.ui.close}>
          <div className="space-y-4">
            <RulesText text={featureDescription(detail, content, labels)} />
            <EntryNotice dictionary={dictionary} entry={{ ref: content.resolve(detail.source, detail.ref) ?? detail.ref, modified: entry?.modified, ai: entry?.ai }} />
          </div>
        </DetailDrawer>
      )}
    </>
  );
}
