import React from 'react';
import type { CampaignWizardFormData, WizardMode } from './types';
import type { CampaignModules } from '../../../types/database.types';

interface StepSummaryProps {
  data: CampaignWizardFormData;
  mode: WizardMode;
  onSubmit: () => void;
  isLoading: boolean;
  errorMessage: string | null;
  successMessage: string | null;
  i18n: any;
}

const MODULE_ICONS: Record<keyof CampaignModules, string> = {
  battlemaps: '🗺️',
  audio: '🎵',
  codex: '📜',
  handouts: '🗝️',
};

export const StepSummary: React.FC<StepSummaryProps> = ({
  data,
  mode,
  onSubmit,
  isLoading,
  errorMessage,
  successMessage,
  i18n,
}) => {
  const t = i18n.campaignWizard;

  const activeModules = (Object.keys(data.modules) as Array<keyof CampaignModules>).filter(
    (key) => data.modules[key]
  );

  return (
    <div className="space-y-5">
      {/* Messages */}
      {errorMessage && (
        <div className="p-3.5 rounded-lg bg-red-950/60 border border-red-800/80 text-red-200 text-xs flex items-center gap-2">
          <span>⚠️</span>
          <span>{errorMessage}</span>
        </div>
      )}

      {successMessage && (
        <div
          className="p-3.5 rounded-lg text-xs flex items-center gap-2 border"
          style={{
            backgroundColor: 'var(--alert-success-bg)',
            borderColor: 'var(--alert-success-border)',
            color: 'var(--alert-success-text)',
          }}
        >
          <span>✨</span>
          <span>{successMessage}</span>
        </div>
      )}

      {/* Campaign Card Preview */}
      <div
        className="rounded-xl overflow-hidden border transition-all"
        style={{
          backgroundColor: 'rgba(15, 23, 34, 0.85)',
          borderColor: 'var(--realm-border-default)',
        }}
      >
        {/* Cover Banner */}
        <div className="relative aspect-[21/9] w-full overflow-hidden bg-slate-950 flex items-center justify-center">
          {data.thumbnailUrl ? (
            <img
              src={data.thumbnailUrl}
              alt={data.title}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-r from-slate-900 via-emerald-950/50 to-slate-900 flex items-center justify-center">
              <span className="text-3xl opacity-40">🏰</span>
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/40 to-transparent pointer-events-none" />

          <div className="absolute bottom-3 left-4 right-4">
            <span
              className="inline-block text-[10px] font-bold tracking-widest uppercase px-2.5 py-0.5 rounded backdrop-blur-md mb-1"
              style={{
                backgroundColor: 'rgba(45, 106, 79, 0.7)',
                color: 'var(--realm-text-brand-hover)',
                border: '1px solid var(--realm-border-accent)',
              }}
            >
              {mode === 'create' ? 'New Realm' : 'Campaign Configuration'}
            </span>
            <h3
              className="text-lg font-serif font-bold tracking-wide truncate"
              style={{ color: 'var(--realm-text-heading)' }}
            >
              {data.title || 'Untitled Campaign'}
            </h3>
          </div>
        </div>

        {/* Content Details */}
        <div className="p-4 space-y-4">
          {/* Premise */}
          <div>
            <p className="text-xs text-slate-300 italic line-clamp-3">
              {data.description || t.summary.noDescription}
            </p>
          </div>

          {/* Languages */}
          <div className="flex items-center gap-2 pt-2 border-t border-slate-800/80">
            <span className="text-xs text-slate-400 font-medium">
              {t.summary.languagesLabel}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {data.languages.map((lang) => (
                <span
                  key={lang}
                  className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider"
                  style={{
                    backgroundColor: 'rgba(45, 106, 79, 0.25)',
                    border: '1px solid var(--realm-border-accent)',
                    color: 'var(--realm-text-accent)',
                  }}
                >
                  {lang}
                </span>
              ))}
            </div>
          </div>

          {/* Active Modules */}
          <div className="pt-2 border-t border-slate-800/80">
            <span className="text-xs text-slate-400 font-medium block mb-2">
              {t.summary.activeModules} ({activeModules.length}/4):
            </span>
            {activeModules.length > 0 ? (
              <div className="grid grid-cols-2 gap-2">
                {activeModules.map((modKey) => {
                  const mod = t.modules[modKey];
                  return (
                    <div
                      key={modKey}
                      className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs"
                      style={{
                        backgroundColor: 'rgba(27, 67, 50, 0.25)',
                        borderColor: 'var(--realm-border-accent)',
                        color: 'var(--realm-text-heading)',
                      }}
                    >
                      <span>{MODULE_ICONS[modKey]}</span>
                      <span className="font-medium truncate">{mod.name}</span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-slate-500 italic">
                {t.summary.noModules}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Action Prompt */}
      <div className="text-center pt-1">
        <p className="text-xs text-slate-400">
          {mode === 'create' ? t.summary.readyToForge : t.summary.readyToSave}
        </p>
      </div>
    </div>
  );
};
