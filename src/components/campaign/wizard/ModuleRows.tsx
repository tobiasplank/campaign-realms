/**
 * The campaign's modules (campaigns.modules), grouped as in the menu, each
 * with its switch. Encounters and Journal have settings of their own behind
 * "Set up", only while they are on.
 */
import Icon from '../../base/Icon';
import Toggle from '../../base/Toggle';
import { AREA_EMBLEMS, AVAILABLE_CAMPAIGN_MODULES, type CampaignArea, type CampaignModuleId } from '../../../lib/campaign/modules';
import { formatMessage } from '../../../lib/ui/format';
import { partVersions } from '../../../lib/versions/current';
import { versionNumber } from '../../../lib/versions/display';
import { MODULE_PARTS } from '../../../lib/versions/parts';
import type { CampaignModules } from '../../../types/database.types';
import type { CampaignFormProps, CampaignWizardText } from './types';
import '../../../styles/campaign-setup.css';

/** The modules with settings of their own */
export type ModuleWithSettings = 'encounters' | 'journal';

const GROUPS: readonly { key: keyof CampaignWizardText['modules']['groups']; modules: readonly { id: CampaignModuleId; area: CampaignArea; settings?: ModuleWithSettings }[] }[] = [
  {
    key: 'play',
    modules: [
      { id: 'encounters', area: 'encounters', settings: 'encounters' },
      { id: 'presentation', area: 'pictures' },
      { id: 'battlemaps', area: 'maps' },
    ],
  },
  {
    key: 'adventure',
    modules: [
      { id: 'quests', area: 'quests' },
      { id: 'journal', area: 'journal', settings: 'journal' },
      { id: 'handouts', area: 'documents' },
      { id: 'shops', area: 'shops' },
      { id: 'planning', area: 'planning' },
    ],
  },
  { key: 'world', modules: [{ id: 'codex', area: 'codex' }] },
];

/** "8 of 9 modules on", or which ones are off */
export function modulesSummary(modules: CampaignModules, t: CampaignWizardText, naming = false): string {
  const off = AVAILABLE_CAMPAIGN_MODULES.filter(({ id }) => !modules[id]);
  const total = AVAILABLE_CAMPAIGN_MODULES.length;
  const counts = { count: total - off.length, total };
  return naming && off.length > 0 ? formatMessage(t.modules.countOff, { ...counts, off: off.map(({ id }) => t.modules[id].name).join(', ') }) : formatMessage(t.modules.count, counts);
}

interface ModuleRowsProps extends CampaignFormProps {
  /** Parts with a release note the reader hasn't seen yet (plan 01, phase 3) */
  newParts?: readonly string[];
  onSetUp: (module: ModuleWithSettings) => void;
}

export default function ModuleRows({ data, update, t, newParts = [], onSetUp }: ModuleRowsProps) {
  const versions = partVersions();
  return (
    <div className="realm-setup-modules">
      {GROUPS.map((group) => (
        <section key={group.key} aria-labelledby={`modules-${group.key}`}>
          <h3 id={`modules-${group.key}`} className="realm-setup-heading">
            {t.modules.groups[group.key]}
          </h3>
          <ul className="realm-surface realm-setup-rows">
            {group.modules.map(({ id, area, settings }) => {
              const part = MODULE_PARTS[id];
              const version = part && versions[part];
              const { name, desc } = t.modules[id];
              const on = Boolean(data.modules[id]);
              return (
                <li key={id} className="realm-setup-row">
                  <Icon name={AREA_EMBLEMS[area]} className="realm-setup-row__icon" />
                  <div className="realm-setup-row__words">
                    <span className="realm-setup-label">
                      {name}
                      {part && newParts.includes(part) && <span className="realm-setup-new">{t.modules.newForYou}</span>}
                    </span>
                    <span className="realm-setup-hint">{desc}</span>
                    {version && <span className="realm-setup-hint">{formatMessage(t.modules.version, { version: versionNumber(version) })}</span>}
                    {settings && on && (
                      <button type="button" className="realm-details-link" aria-label={formatMessage(t.modules.setUpModule, { module: name })} onClick={() => onSetUp(settings)}>
                        {t.modules.setUp}
                      </button>
                    )}
                  </div>
                  <Toggle checked={on} onChange={(next) => update({ modules: { ...data.modules, [id]: next } })} ariaLabel={name} />
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
