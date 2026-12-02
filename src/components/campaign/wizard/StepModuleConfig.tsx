import React, { useState } from 'react';
import Icon from '../../base/Icon';
import { CAMPAIGN_MODULE_ICONS } from '../../../lib/campaign/modules';
import type { CampaignWizardFormData } from './types';
import type { CampaignModules } from '../../../types/database.types';

interface StepModuleConfigProps {
  moduleKey: keyof CampaignModules;
  data: CampaignWizardFormData;
  onChange: (updates: Partial<CampaignWizardFormData>) => void;
  i18n: any;
  onBackToModules: () => void;
}

export const StepModuleConfig: React.FC<StepModuleConfigProps> = ({
  moduleKey,
  data,
  onChange,
  i18n,
  onBackToModules,
}) => {
  const t = i18n.campaignWizard;
  const cfg = t.moduleConfig;
  const modI18n = t.modules[moduleKey];
  const modSettings = cfg[moduleKey];

  // Local state for mock toggles in the preview template
  const [mockSettings, setMockSettings] = useState({
    setting1: true,
    setting2: true,
    setting3: true,
    volume: 75,
  });

  const toggleMock = (key: 'setting1' | 'setting2' | 'setting3') => {
    setMockSettings((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const isEnabled = Boolean(data.modules[moduleKey]);

  const handleDisableModule = () => {
    onChange({
      modules: {
        ...data.modules,
        [moduleKey]: false,
      },
    });
    onBackToModules();
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Module Title & WIP Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800/80">
        <div>
          <div className="flex items-center gap-2.5">
            <h3
              className="text-base font-serif font-bold tracking-wide"
              style={{ color: 'var(--realm-text-heading)' }}
            >
              {modI18n?.name || moduleKey}
            </h3>
            <span
              className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-2xs font-bold uppercase tracking-wider"
              style={{
                backgroundColor: 'rgba(217, 119, 6, 0.15)',
                border: '1px solid rgba(217, 119, 6, 0.4)',
                color: '#fbbf24',
              }}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
              {cfg.wipBadge}
            </span>
          </div>
          <p className="text-xs text-fg-muted mt-1 max-w-xl leading-relaxed">
            {modI18n?.desc}
          </p>
        </div>

        <button
          type="button"
          onClick={onBackToModules}
          className="self-start sm:self-auto px-3 py-1.5 rounded-lg text-xs font-medium text-fg-muted hover:text-white bg-slate-900/60 hover:bg-slate-800/80 border border-slate-700/60 transition-colors flex items-center gap-1.5"
        >
          <Icon name="arrow-left" />
          <span>{cfg.backToOverview}</span>
        </button>
      </div>

      {/* Atmospheric Notice Box */}
      <div
        className="p-4 rounded-xl border flex items-start gap-3.5 shadow-sm"
        style={{
          backgroundColor: 'rgba(15, 23, 42, 0.65)',
          borderColor: 'var(--realm-border-accent)',
        }}
      >
        <div
          className="w-8 h-8 rounded-lg flex items-center justify-center text-sm shrink-0"
          style={{
            backgroundColor: 'rgba(45, 106, 79, 0.25)',
            border: '1px solid var(--realm-border-accent-strong)',
            color: 'var(--realm-text-brand-hover)',
          }}
        >
          <Icon name={CAMPAIGN_MODULE_ICONS[moduleKey]} size={16} />
        </div>
        <div className="text-xs space-y-1">
          <p className="font-semibold text-fg">
            {cfg.statusActive}
          </p>
          <p className="text-fg-muted leading-relaxed">
            {cfg.wipNotice}
          </p>
        </div>
      </div>

      {/* Preconfigured Settings Preview Section */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h4
            className="text-xs font-bold uppercase tracking-wider text-fg-muted font-mono"
          >
            {cfg.settingsPreview}
          </h4>
          <span className="text-2xs text-fg-faint font-medium">
            Standard-Konfiguration
          </span>
        </div>

        <div className="space-y-2.5">
          {/* Setting 1 */}
          <div
            onClick={() => toggleMock('setting1')}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === ' ' || e.key === 'Enter') {
                e.preventDefault();
                toggleMock('setting1');
              }
            }}
            className="p-3.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-4 bg-slate-900/40 hover:bg-slate-900/70 border-slate-800/80"
          >
            <div className="space-y-0.5">
              <span className="text-xs font-semibold text-fg block">
                {modSettings?.setting1Title || 'Standard-Einstellung'}
              </span>
              <span className="text-2xs text-fg-muted block leading-relaxed">
                {modSettings?.setting1Desc || 'Automatische Standard-Regelung für dieses Modul.'}
              </span>
            </div>

            {/* Toggle Switch */}
            <div
              className="relative w-10 h-5 rounded-full p-0.5 transition-colors cursor-pointer shrink-0"
              style={{
                background: mockSettings.setting1
                  ? 'var(--toggle-default-active-track)'
                  : 'var(--toggle-track-bg)',
                border: mockSettings.setting1
                  ? '1px solid var(--toggle-default-active-border)'
                  : '1px solid var(--toggle-track-border)',
              }}
            >
              <div
                className="w-3.5 h-3.5 rounded-full transition-transform transform"
                style={{
                  transform: mockSettings.setting1 ? 'translateX(18px)' : 'translateX(0px)',
                  background: mockSettings.setting1
                    ? 'var(--toggle-default-active-thumb)'
                    : 'var(--toggle-thumb-bg)',
                }}
              />
            </div>
          </div>

          {/* Setting 2 */}
          <div
            onClick={() => toggleMock('setting2')}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === ' ' || e.key === 'Enter') {
                e.preventDefault();
                toggleMock('setting2');
              }
            }}
            className="p-3.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-4 bg-slate-900/40 hover:bg-slate-900/70 border-slate-800/80"
          >
            <div className="space-y-0.5">
              <span className="text-xs font-semibold text-fg block">
                {modSettings?.setting2Title || 'Erweiterte Voreinstellung'}
              </span>
              <span className="text-2xs text-fg-muted block leading-relaxed">
                {modSettings?.setting2Desc || 'Präzise Ausrichtung am virtuellen Spieltisch.'}
              </span>
            </div>

            <div
              className="relative w-10 h-5 rounded-full p-0.5 transition-colors cursor-pointer shrink-0"
              style={{
                background: mockSettings.setting2
                  ? 'var(--toggle-default-active-track)'
                  : 'var(--toggle-track-bg)',
                border: mockSettings.setting2
                  ? '1px solid var(--toggle-default-active-border)'
                  : '1px solid var(--toggle-track-border)',
              }}
            >
              <div
                className="w-3.5 h-3.5 rounded-full transition-transform transform"
                style={{
                  transform: mockSettings.setting2 ? 'translateX(18px)' : 'translateX(0px)',
                  background: mockSettings.setting2
                    ? 'var(--toggle-default-active-thumb)'
                    : 'var(--toggle-thumb-bg)',
                }}
              />
            </div>
          </div>

          {/* Setting 3 */}
          <div
            onClick={() => toggleMock('setting3')}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === ' ' || e.key === 'Enter') {
                e.preventDefault();
                toggleMock('setting3');
              }
            }}
            className="p-3.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-4 bg-slate-900/40 hover:bg-slate-900/70 border-slate-800/80"
          >
            <div className="space-y-0.5">
              <span className="text-xs font-semibold text-fg block">
                {modSettings?.setting3Title || 'Sicherheits- & Freigabe-Option'}
              </span>
              <span className="text-2xs text-fg-muted block leading-relaxed">
                {modSettings?.setting3Desc || 'Kontrolle über Sichtbarkeit und Berechtigungen.'}
              </span>
            </div>

            <div
              className="relative w-10 h-5 rounded-full p-0.5 transition-colors cursor-pointer shrink-0"
              style={{
                background: mockSettings.setting3
                  ? 'var(--toggle-default-active-track)'
                  : 'var(--toggle-track-bg)',
                border: mockSettings.setting3
                  ? '1px solid var(--toggle-default-active-border)'
                  : '1px solid var(--toggle-track-border)',
              }}
            >
              <div
                className="w-3.5 h-3.5 rounded-full transition-transform transform"
                style={{
                  transform: mockSettings.setting3 ? 'translateX(18px)' : 'translateX(0px)',
                  background: mockSettings.setting3
                    ? 'var(--toggle-default-active-thumb)'
                    : 'var(--toggle-thumb-bg)',
                }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Module Deactivation Option */}
      <div className="pt-2 flex items-center justify-between text-xs text-fg-muted border-t border-slate-800/60">
        <span>Du möchtest dieses Modul für die Kampagne nicht nutzen?</span>
        <button
          type="button"
          onClick={handleDisableModule}
          className="text-red-400/90 hover:text-red-300 transition-colors font-medium hover:underline text-xs"
        >
          Modul deaktivieren
        </button>
      </div>
    </div>
  );
};

export default StepModuleConfig;
