/** "Womit reist ihr?" (plan 10, step 1b): the means of travel of the SRD and those the campaign made up, which DM roles add here */
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import ChoiceRows from '../../base/ChoiceRows';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/mapRoads';
import { MEANS, floats, vesselOf, type SrdMeans } from '../../../lib/maps/network/plan';
import { isWaterway } from '../../../lib/maps/network/roads';
import { compareLabels } from '../../../lib/ui/collate';
import { formatMessage } from '../../../lib/ui/format';
import { MapPanel } from '../MapPage';
import { meansDetail } from './roadTexts';
import type { MeansOfCampaign } from './useMeans';
import type { Roads } from './useRoads';

interface MeansPanelProps {
  lang: Locale;
  roads: Roads;
  own: MeansOfCampaign;
  onClose: () => void;
}

export default function MeansPanel({ lang, roads: { roads, trip, change, setMode, canEdit }, own, onClose }: MeansPanelProps) {
  const { close, route: t } = getTranslations(lang).mapRoads;
  const water = roads.lines.some(({ kind }) => isWaterway(kind));
  const chosen = own.all.find(({ means }) => means.id === trip.means);
  // Means that are gone fall back to walking
  const value = chosen || MEANS.some((one) => one === trip.means) ? trip.means : 'foot';
  const rowsOf = (means: readonly SrdMeans[]) => means.map((one) => ({ value: one as string, label: t.meansOf[one], detail: meansDetail(one, trip.pace, lang) }));
  const choose = (means: string) => change({ means });
  const sorted = [...own.all].sort((a, b) => compareLabels(a.means.name, b.means.name, lang));
  return (
    <MapPanel title={t.meansTitle} closeLabel={close} onClose={onClose} id="means">
      <Button variant="ghost" size="sm" icon="arrow-left" className="self-start justify-self-start" onClick={() => setMode({ kind: 'plan', picking: null })}>
        {t.title}
      </Button>
      {own.failed && <Alert tone="danger">{t.meansFailed}</Alert>}
      <ChoiceRows label={t.meansWays.land} value={value} onChange={choose} options={rowsOf(['foot', 'mount'])} hint={canEdit ? `${t.mountHint} ${t.mountHintDm}` : t.mountHint} />
      {(sorted.length > 0 || canEdit) && (
        <div className="space-y-1.5">
          {sorted.length > 0 && (
            <ChoiceRows
              label={t.ownMeans}
              value={value}
              onChange={choose}
              options={sorted.map(({ means, shared }) => {
                const detail = meansDetail(means, trip.pace, lang);
                return { value: means.id, label: means.name, detail: shared || !canEdit ? detail : formatMessage(t.meansForDms, { detail }) };
              })}
            />
          )}
          {canEdit && (
            <div className="flex flex-wrap gap-x-4">
              {chosen && (
                <Button variant="ghost" size="sm" icon="pencil" onClick={() => setMode({ kind: 'plan', picking: null, page: { edit: chosen.means.id } })}>
                  {formatMessage(t.meansEdit, { name: chosen.means.name })}
                </Button>
              )}
              <Button variant="ghost" size="sm" icon="plus" onClick={() => setMode({ kind: 'plan', picking: null, page: { edit: null } })}>
                {t.meansAdd}
              </Button>
            </div>
          )}
        </div>
      )}
      {water && <ChoiceRows label={t.meansWays.water} value={value} onChange={choose} options={rowsOf(MEANS.filter((one) => floats(one)))} />}
      <ChoiceRows label={t.meansWays.air} value={value} onChange={choose} options={rowsOf(MEANS.filter((one) => vesselOf(one) !== undefined && !floats(one)))} />
    </MapPanel>
  );
}
