import React from 'react';
import type { CampaignWizardFormData } from './types';
import type { CampaignModules } from '../../../types/database.types';

interface StepModulesProps {
  data: CampaignWizardFormData;
  onChange: (updates: Partial<CampaignWizardFormData>) => void;
  i18n: any;
  onConfigureModule?: (moduleKey: keyof CampaignModules) => void;
}

interface ModuleDefinition {
  key: keyof CampaignModules;
  renderIcon: () => React.ReactNode;
}

const MODULES_LIST: ModuleDefinition[] = [
  {
    key: 'battlemaps',
    renderIcon: () => (
      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7" />
      </svg>
    ),
  },
  {
    key: 'audio',
    renderIcon: () => (
      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 19V6l12-3v13M9 19c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zm12-3c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zM9 10l12-3" />
      </svg>
    ),
  },
  {
    key: 'codex',
    renderIcon: () => (
      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
      </svg>
    ),
  },
  {
    key: 'handouts',
    renderIcon: () => (
      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
      </svg>
    ),
  },
];

export const StepModules: React.FC<StepModulesProps> = ({
  data,
  onChange,
  i18n,
  onConfigureModule,
}) => {
  const t = i18n.campaignWizard;

  const toggleModule = (moduleKey: keyof CampaignModules) => {
    onChange({
      modules: {
        ...data.modules,
        [moduleKey]: !data.modules[moduleKey],
      },
    });
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-150">
      <div className="mb-1">
        <h4
          className="text-base font-semibold tracking-wide"
          style={{ color: 'var(--realm-text-heading)' }}
        >
          {t.modules.title}
        </h4>
        <p className="text-xs text-slate-400 mt-1 max-w-2xl leading-relaxed">
          {t.modules.subtitle}
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {MODULES_LIST.map(({ key, renderIcon }) => {
          const isEnabled = Boolean(data.modules[key]);
          const modI18n = t.modules[key];

          return (
            <div
              key={key}
              className="group relative select-none rounded-2xl p-5 border transition-all flex flex-col justify-between min-h-[155px]"
              style={{
                backgroundColor: isEnabled
                  ? 'rgba(15, 23, 34, 0.9)'
                  : 'rgba(11, 17, 26, 0.65)',
                borderColor: isEnabled
                  ? 'var(--realm-border-accent-strong)'
                  : 'var(--realm-border-subtle)',
                boxShadow: isEnabled
                  ? '0 0 20px rgba(45, 106, 79, 0.22)'
                  : 'none',
              }}
            >
              <div>
                <div className="flex items-start justify-between gap-3 mb-2.5">
                  <div className="flex items-center gap-3">
                    <div
                      className="w-10 h-10 rounded-xl flex items-center justify-center transition-transform group-hover:scale-105 shrink-0"
                      style={{
                        backgroundColor: isEnabled
                          ? 'rgba(45, 106, 79, 0.25)'
                          : 'rgba(15, 23, 42, 0.5)',
                        border: '1px solid var(--realm-border-subtle)',
                        color: isEnabled
                          ? 'var(--realm-text-brand-hover)'
                          : '#94a3b8',
                      }}
                    >
                      {renderIcon()}
                    </div>
                    <div>
                      <h5
                        className="text-sm font-semibold tracking-wide"
                        style={{
                          color: isEnabled
                            ? 'var(--realm-text-brand-hover)'
                            : 'var(--realm-text-subheading)',
                        }}
                      >
                        {modI18n.name}
                      </h5>
                      <span
                        className="inline-block text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded mt-0.5 font-mono"
                        style={{
                          backgroundColor: isEnabled
                            ? 'rgba(45, 106, 79, 0.3)'
                            : 'rgba(51, 65, 85, 0.25)',
                          color: isEnabled
                            ? 'var(--realm-text-accent)'
                            : '#64748b',
                        }}
                      >
                        {isEnabled ? 'Aktiv' : 'Deaktiviert'}
                      </span>
                    </div>
                  </div>

                  {/* Toggle Switch Component */}
                  <div
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleModule(key);
                    }}
                    role="button"
                    tabIndex={0}
                    aria-label={`Toggle ${modI18n.name}`}
                    onKeyDown={(e) => {
                      if (e.key === ' ' || e.key === 'Enter') {
                        e.preventDefault();
                        toggleModule(key);
                      }
                    }}
                    className="relative w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer shrink-0"
                    style={{
                      background: isEnabled
                        ? 'var(--toggle-default-active-track)'
                        : 'var(--toggle-track-bg)',
                      border: isEnabled
                        ? '1px solid var(--toggle-default-active-border)'
                        : '1px solid var(--toggle-track-border)',
                      boxShadow: isEnabled
                        ? 'var(--toggle-default-active-glow)'
                        : 'inset 0 2px 4px rgba(0, 0, 0, 0.6)',
                    }}
                  >
                    <div
                      className="w-4 h-4 rounded-full transition-transform transform"
                      style={{
                        transform: isEnabled ? 'translateX(20px)' : 'translateX(0px)',
                        background: isEnabled
                          ? 'var(--toggle-default-active-thumb)'
                          : 'var(--toggle-thumb-bg)',
                        border: isEnabled
                          ? '1px solid var(--toggle-default-active-thumb-border)'
                          : '1px solid var(--toggle-thumb-border)',
                        boxShadow: '0 2px 6px rgba(0, 0, 0, 0.6)',
                      }}
                    />
                  </div>
                </div>

                <p className="text-xs text-slate-400 leading-relaxed mt-2 line-clamp-3">
                  {modI18n.desc}
                </p>
              </div>

              {/* Direct Configuration Jump Link if Module is Enabled */}
              {isEnabled && onConfigureModule && (
                <div className="pt-3 mt-2 border-t border-slate-800/60 flex items-center justify-end">
                  <button
                    type="button"
                    onClick={() => onConfigureModule(key)}
                    className="text-[11px] font-semibold text-emerald-400 hover:text-emerald-300 transition-colors flex items-center gap-1 group/btn"
                  >
                    <span>Modul-Einstellungen ansehen</span>
                    <span className="transition-transform group-hover/btn:translate-x-0.5">→</span>
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default StepModules;
