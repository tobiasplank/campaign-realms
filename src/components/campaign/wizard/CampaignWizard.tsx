import React, { useState, useEffect } from 'react';
import type { CampaignWizardProps, CampaignWizardFormData } from './types';
import type { CampaignModules } from '../../../types/database.types';
import { StepBasicInfo } from './StepBasicInfo';
import { StepModules } from './StepModules';
import { StepModuleConfig } from './StepModuleConfig';
import { StepSummary } from './StepSummary';
import { StepDeletion } from './StepDeletion';
import { de } from '../../../i18n/de';
import { en } from '../../../i18n/en';

type WizardStepKey =
  | 'basic'
  | 'modules'
  | 'module:battlemaps'
  | 'module:audio'
  | 'module:codex'
  | 'module:handouts'
  | 'summary'
  | 'deletion';

const MODULE_KEYS: (keyof CampaignModules)[] = ['battlemaps', 'audio', 'codex', 'handouts'];

export const CampaignWizard: React.FC<CampaignWizardProps> = ({
  mode = 'create',
  campaignId,
  initialData,
  isOpen = true,
  onClose,
  onSuccess,
  lang = 'de',
  userRole,
}) => {
  const i18n = lang === 'en' ? en : de;
  const t = i18n.campaignWizard;

  const canDelete = mode === 'settings' && userRole === 'owner';

  const [currentStep, setCurrentStep] = useState<WizardStepKey>('basic');
  const [formData, setFormData] = useState<CampaignWizardFormData>({
    title: initialData?.title || '',
    description: initialData?.description || '',
    languages: initialData?.languages && initialData.languages.length > 0 ? initialData.languages : ['de', 'en'],
    thumbnailUrl: initialData?.thumbnailUrl || '',
    modules: initialData?.modules || {
      battlemaps: true,
      audio: true,
      codex: true,
      handouts: true,
    },
  });

  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Sync initialData if updated externally
  useEffect(() => {
    if (initialData) {
      setFormData((prev) => ({
        ...prev,
        title: initialData.title ?? prev.title,
        description: initialData.description ?? prev.description,
        languages: initialData.languages ?? prev.languages,
        thumbnailUrl: initialData.thumbnailUrl ?? prev.thumbnailUrl,
        modules: initialData.modules ?? prev.modules,
      }));
    }
  }, [initialData]);

  const handleDismiss = () => {
    if (onClose) {
      onClose();
    } else if (mode === 'create' && typeof window !== 'undefined') {
      window.location.href = '/dashboard';
    }
  };

  // Handle escape key to close
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleDismiss();
      }
    };
    if (isOpen) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, mode]);

  // Ordered list of currently activated modules
  const activeModuleKeys = MODULE_KEYS.filter((key) => Boolean(formData.modules[key]));

  // Auto-fallback if the user deactivates a module while viewing its config
  useEffect(() => {
    if (currentStep.startsWith('module:')) {
      const modKey = currentStep.replace('module:', '') as keyof CampaignModules;
      if (!formData.modules[modKey]) {
        setCurrentStep('modules');
      }
    }
  }, [formData.modules, currentStep]);

  if (!isOpen) return null;

  const handleUpdate = (updates: Partial<CampaignWizardFormData>) => {
    setFormData((prev) => ({ ...prev, ...updates }));
    setErrorMessage(null);
  };

  const validateBasicInfo = (): boolean => {
    const trimmedTitle = formData.title.trim();
    if (!trimmedTitle) {
      setErrorMessage(t.validation.titleRequired);
      return false;
    }
    if (trimmedTitle.length < 3) {
      setErrorMessage(t.validation.titleMinLength);
      return false;
    }
    if (trimmedTitle.length > 60) {
      setErrorMessage(t.validation.titleMaxLength);
      return false;
    }
    if (formData.languages.length === 0) {
      setErrorMessage(t.validation.languageRequired);
      return false;
    }
    return true;
  };

  const handleNavigate = (targetStep: WizardStepKey) => {
    if (targetStep === currentStep) return;
    if (targetStep !== 'basic' && !validateBasicInfo()) {
      setCurrentStep('basic');
      return;
    }
    setErrorMessage(null);
    setCurrentStep(targetStep);
  };

  const handleNext = () => {
    if (currentStep === 'basic') {
      if (validateBasicInfo()) {
        setErrorMessage(null);
        setCurrentStep('modules');
      }
      return;
    }

    if (currentStep === 'modules') {
      setErrorMessage(null);
      // Advance to the first activated module if available, otherwise jump directly to summary
      if (activeModuleKeys.length > 0) {
        setCurrentStep(`module:${activeModuleKeys[0]}`);
      } else {
        setCurrentStep('summary');
      }
      return;
    }

    if (currentStep.startsWith('module:')) {
      setErrorMessage(null);
      const modKey = currentStep.replace('module:', '') as keyof CampaignModules;
      const currentIdx = activeModuleKeys.indexOf(modKey);
      if (currentIdx !== -1 && currentIdx < activeModuleKeys.length - 1) {
        setCurrentStep(`module:${activeModuleKeys[currentIdx + 1]}`);
      } else {
        setCurrentStep('summary');
      }
      return;
    }

    if (currentStep === 'summary') {
      handleSubmit();
      return;
    }
  };

  const handleBack = () => {
    setErrorMessage(null);

    if (currentStep === 'modules') {
      setCurrentStep('basic');
      return;
    }

    if (currentStep.startsWith('module:')) {
      const modKey = currentStep.replace('module:', '') as keyof CampaignModules;
      const currentIdx = activeModuleKeys.indexOf(modKey);
      if (currentIdx > 0) {
        setCurrentStep(`module:${activeModuleKeys[currentIdx - 1]}`);
      } else {
        setCurrentStep('modules');
      }
      return;
    }

    if (currentStep === 'summary') {
      if (activeModuleKeys.length > 0) {
        setCurrentStep(`module:${activeModuleKeys[activeModuleKeys.length - 1]}`);
      } else {
        setCurrentStep('modules');
      }
      return;
    }

    if (currentStep === 'deletion') {
      setCurrentStep('summary');
      return;
    }
  };

  const handleSubmit = async () => {
    if (!validateBasicInfo()) {
      setCurrentStep('basic');
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      if (mode === 'create') {
        const payload = {
          title: formData.title.trim(),
          description: formData.description.trim() || null,
          languages: formData.languages,
          thumbnail_url: formData.thumbnailUrl || null,
          modules: formData.modules,
        };

        const res = await fetch('/api/campaigns/create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

        const json = await res.json();

        if (!res.ok || !json.success) {
          throw new Error(json.error || t.notifications.genericError);
        }

        setSuccessMessage(t.notifications.createSuccess);

        if (onSuccess) {
          onSuccess(json);
        }

        window.location.href = `/campaigns/${json.campaignId}`;
      } else {
        // Mode === 'settings'
        if (!campaignId) {
          throw new Error('Missing campaign ID for settings update.');
        }

        const payload = {
          title: formData.title.trim(),
          description: formData.description.trim() || null,
          languages: formData.languages,
          thumbnail_url: formData.thumbnailUrl || null,
          modules: formData.modules,
        };

        const res = await fetch(`/api/campaigns/${campaignId}/settings`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

        const json = await res.json();

        if (!res.ok || !json.success) {
          throw new Error(json.error || t.notifications.genericError);
        }

        setSuccessMessage(t.notifications.updateSuccess);

        if (onSuccess) {
          onSuccess(json.campaign);
        }

        setTimeout(() => {
          if (onClose) onClose();
        }, 1200);
      }
    } catch (err: any) {
      console.error('Wizard submission error:', err);
      setErrorMessage(err?.message || t.notifications.genericError);
    } finally {
      setIsLoading(false);
    }
  };

  const mainSteps: {
    key: 'basic' | 'modules' | 'summary';
    num: number;
    label: string;
  }[] = [
    { key: 'basic', num: 1, label: t.steps.basicInfo },
    { key: 'modules', num: 2, label: t.steps.modules },
    { key: 'summary', num: 3, label: t.steps.summary },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-950/85 backdrop-blur-md transition-opacity animate-in fade-in duration-200"
        onClick={handleDismiss}
      />

      {/* Modal Dialog Card - Roomy & Generous Max-Width */}
      <div
        role="dialog"
        aria-modal="true"
        className="relative w-full max-w-5xl xl:max-w-6xl rounded-2xl border shadow-2xl overflow-hidden flex flex-col my-auto transition-all transform animate-in zoom-in-95 duration-200"
        style={{
          backgroundColor: 'rgba(13, 19, 27, 0.98)',
          borderColor: 'var(--realm-border-accent)',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.85), 0 0 35px rgba(45, 106, 79, 0.22)',
        }}
      >
        {/* Subtle Ambient Radial Glow on Modal Header */}
        <div
          className="absolute top-0 left-1/2 -translate-x-1/2 w-96 h-32 pointer-events-none opacity-40 blur-3xl"
          style={{ background: 'radial-gradient(circle, var(--realm-forest) 0%, transparent 70%)' }}
        />

        {/* Modal Header */}
        <div className="relative px-6 sm:px-8 pt-5 pb-4 border-b border-slate-800/80 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
              style={{
                backgroundColor: 'rgba(45, 106, 79, 0.3)',
                border: '1px solid var(--realm-border-accent-strong)',
                color: 'var(--realm-text-brand-hover)',
              }}
            >
              {mode === 'create' ? (
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
                </svg>
              ) : (
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
              )}
            </div>
            <div>
              <h2
                className="text-lg font-serif font-bold tracking-wide"
                style={{ color: 'var(--realm-text-heading)' }}
              >
                {mode === 'create' ? t.createTitle : t.settingsTitle}
              </h2>
              <p className="text-xs text-slate-400">
                {mode === 'create' ? t.createSubtitle : t.settingsSubtitle}
              </p>
            </div>
          </div>

          {(onClose || mode === 'create') && (
            <button
              type="button"
              onClick={handleDismiss}
              aria-label="Close modal"
              className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800/60 transition-colors"
            >
              ✕
            </button>
          )}
        </div>

        {/* Main Content Layout: Left Table of Contents Pill + Right Form Area */}
        <div className="flex flex-col md:flex-row flex-1 overflow-hidden min-h-[540px]">
          {/* Left Vertical Table of Contents Pill */}
          <div className="w-full md:w-72 lg:w-80 shrink-0 p-4 sm:p-5 border-b md:border-b-0 md:border-r border-slate-800/80 bg-slate-950/60 flex flex-col justify-between">
            <div className="space-y-3">
              {/* Table of Contents Header - No Emojis */}
              <div className="flex items-center justify-between px-2 pb-2 border-b border-slate-800/60">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  {t.tocTitle || 'Inhaltsverzeichnis'}
                </span>
                <span className="text-[10px] font-semibold text-slate-500 font-mono">
                  {currentStep === 'basic'
                    ? '1 / 3'
                    : currentStep === 'modules' || currentStep.startsWith('module:')
                    ? '2 / 3'
                    : currentStep === 'summary'
                    ? '3 / 3'
                    : t.deletion.navLabel}
                </span>
              </div>

              {/* Vertical Navigation Container */}
              <div className="rounded-2xl p-2 border border-slate-800/80 bg-slate-900/50 flex flex-col gap-1.5 shadow-inner">
                {mainSteps.map((step) => {
                  const isMainActive =
                    step.key === 'basic'
                      ? currentStep === 'basic'
                      : step.key === 'modules'
                      ? currentStep === 'modules' || currentStep.startsWith('module:')
                      : currentStep === 'summary';

                  const isPast =
                    step.key === 'basic'
                      ? currentStep !== 'basic' && formData.title.trim().length >= 3
                      : step.key === 'modules'
                      ? currentStep === 'summary' || currentStep === 'deletion'
                      : step.key === 'summary'
                      ? currentStep === 'deletion'
                      : false;

                  return (
                    <React.Fragment key={step.key}>
                      <button
                        type="button"
                        onClick={() => handleNavigate(step.key)}
                        className="w-full text-left flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-medium transition-all group"
                        style={{
                          backgroundColor: isMainActive
                            ? 'rgba(45, 106, 79, 0.4)'
                            : isPast
                            ? 'rgba(15, 23, 42, 0.5)'
                            : 'transparent',
                          border: isMainActive
                            ? '1px solid var(--realm-border-accent-strong)'
                            : isPast
                            ? '1px solid var(--realm-border-subtle)'
                            : '1px solid transparent',
                          color: isMainActive
                            ? 'var(--realm-text-brand-hover)'
                            : isPast
                            ? 'var(--realm-text-accent)'
                            : 'var(--realm-text-subheading)',
                        }}
                      >
                        <div className="flex items-center gap-2.5 truncate">
                          <span
                            className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 transition-colors"
                            style={{
                              backgroundColor: isMainActive
                                ? 'var(--realm-forest)'
                                : isPast
                                ? 'rgba(45, 106, 79, 0.5)'
                                : 'rgba(51, 65, 85, 0.5)',
                              color: '#ffffff',
                            }}
                          >
                            {isPast ? '✓' : step.num}
                          </span>
                          <span className="truncate">{step.label}</span>
                        </div>
                      </button>

                      {/* Active modules under step 2 without numbering - Roomy & Clickable */}
                      {step.key === 'modules' && activeModuleKeys.length > 0 && (
                        <div className="pl-6 pr-1 py-1.5 space-y-1.5 my-0.5">
                          {activeModuleKeys.map((modKey) => {
                            const isModActive = currentStep === `module:${modKey}`;
                            const modName = t.modules[modKey]?.name || modKey;

                            return (
                              <button
                                key={modKey}
                                type="button"
                                onClick={() => handleNavigate(`module:${modKey}`)}
                                className="w-full text-left px-3 py-2 rounded-xl text-xs font-medium transition-all flex items-center justify-between group border"
                                style={{
                                  backgroundColor: isModActive
                                    ? 'rgba(45, 106, 79, 0.35)'
                                    : 'rgba(15, 23, 42, 0.45)',
                                  borderColor: isModActive
                                    ? 'var(--realm-border-accent-strong)'
                                    : 'var(--realm-border-subtle)',
                                  color: isModActive
                                    ? 'var(--realm-text-brand-hover)'
                                    : '#94a3b8',
                                }}
                              >
                                <div className="flex items-center gap-2.5 truncate">
                                  <span
                                    className={`w-2 h-2 rounded-full shrink-0 transition-all ${
                                      isModActive
                                        ? 'bg-emerald-400 shadow-sm shadow-emerald-400/80 scale-110'
                                        : 'bg-emerald-600/70 group-hover:bg-emerald-500'
                                    }`}
                                  />
                                  <span className="truncate">{modName}</span>
                                </div>

                                <span className="text-[10px] font-mono text-slate-500 group-hover:text-slate-300">
                                  {isModActive ? '●' : '→'}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </React.Fragment>
                  );
                })}
              </div>
            </div>

            {/* Bottom Deletion Area for Owner (Replaces settings owner footer) */}
            {canDelete ? (
              <div className="pt-3 border-t border-slate-800/70">
                <button
                  type="button"
                  onClick={() => handleNavigate('deletion')}
                  className={`w-full text-left flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-medium transition-all group border ${
                    currentStep === 'deletion'
                      ? 'bg-red-950/40 border-red-800/60 text-red-200 shadow-sm'
                      : 'bg-slate-900/40 hover:bg-red-950/20 border-slate-800/80 hover:border-red-900/40 text-slate-400 hover:text-red-300'
                  }`}
                >
                  <div className="flex items-center gap-2.5 truncate">
                    <span
                      className={`w-5 h-5 rounded-md flex items-center justify-center text-[10px] shrink-0 transition-colors ${
                        currentStep === 'deletion'
                          ? 'bg-red-900/70 text-red-100 border border-red-700/60'
                          : 'bg-slate-800/80 text-slate-400 group-hover:bg-red-950/60 group-hover:text-red-300'
                      }`}
                    >
                      <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                      </svg>
                    </span>
                    <span className="truncate font-medium">{t.steps.deletion || 'Kampagne löschen'}</span>
                  </div>
                  <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-red-950/60 border border-red-900/50 text-red-400/90 shrink-0">
                    {t.deletion.navLabel}
                  </span>
                </button>
              </div>
            ) : mode === 'create' ? (
              <div className="pt-3 hidden md:block border-t border-slate-800/60">
                <div className="px-3 py-2 rounded-xl bg-slate-900/40 border border-slate-800/60 text-[10px] text-slate-400 flex items-center justify-between">
                  <span>{t.createTitle}</span>
                  <span className="font-mono uppercase text-[9px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                    Draft
                  </span>
                </div>
              </div>
            ) : null}
          </div>

          {/* Right Main Body & Footer */}
          <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
            {/* Scrollable Content Viewport */}
            <div className="p-6 sm:p-8 flex-1 overflow-y-auto min-h-[460px] max-h-[70vh]">
              {errorMessage && currentStep !== 'summary' && currentStep !== 'deletion' && (
                <div className="mb-4 p-3 rounded-lg bg-red-950/60 border border-red-800/80 text-red-200 text-xs flex items-center gap-2">
                  <span>{errorMessage}</span>
                </div>
              )}

              {currentStep === 'basic' && (
                <StepBasicInfo data={formData} onChange={handleUpdate} i18n={i18n} />
              )}

              {currentStep === 'modules' && (
                <StepModules
                  data={formData}
                  onChange={handleUpdate}
                  i18n={i18n}
                  onConfigureModule={(modKey) => handleNavigate(`module:${modKey}`)}
                />
              )}

              {currentStep.startsWith('module:') && (
                <StepModuleConfig
                  moduleKey={currentStep.replace('module:', '') as keyof CampaignModules}
                  data={formData}
                  onChange={handleUpdate}
                  i18n={i18n}
                  onBackToModules={() => setCurrentStep('modules')}
                />
              )}

              {currentStep === 'summary' && (
                <StepSummary
                  data={formData}
                  mode={mode}
                  onSubmit={handleSubmit}
                  isLoading={isLoading}
                  errorMessage={errorMessage}
                  successMessage={successMessage}
                  i18n={i18n}
                />
              )}

              {currentStep === 'deletion' && canDelete && (
                <StepDeletion
                  campaignId={campaignId}
                  campaignTitle={initialData?.title || formData.title}
                  i18n={i18n}
                  onSuccess={onClose}
                />
              )}
            </div>

            {/* Modal Footer Controls */}
            <div className="px-6 sm:px-8 py-4 bg-slate-950/70 border-t border-slate-800/80 flex items-center justify-between">
              <div>
                {currentStep !== 'basic' ? (
                  <button
                    type="button"
                    onClick={handleBack}
                    disabled={isLoading}
                    className="px-4 py-2 rounded-lg text-xs font-semibold tracking-wider text-slate-300 hover:text-white bg-slate-900/60 hover:bg-slate-800/80 border border-slate-700/60 transition-all flex items-center gap-1.5"
                  >
                    <span>←</span>
                    <span>{t.actions.back}</span>
                  </button>
                ) : (onClose || mode === 'create') ? (
                  <button
                    type="button"
                    onClick={handleDismiss}
                    disabled={isLoading}
                    className="px-4 py-2 rounded-lg text-xs font-semibold tracking-wider text-slate-400 hover:text-slate-200 transition-colors"
                  >
                    {t.actions.cancel}
                  </button>
                ) : <div />}
              </div>

              <div className="flex items-center gap-3">
                {currentStep !== 'summary' && currentStep !== 'deletion' && (
                  <button
                    type="button"
                    onClick={handleNext}
                    className="px-5 py-2.5 rounded-lg text-xs font-bold tracking-wider uppercase transition-all flex items-center gap-2 shadow-lg"
                    style={{
                      background: 'var(--btn-primary-bg)',
                      border: '1px solid var(--btn-primary-border)',
                      color: 'var(--btn-primary-color)',
                      boxShadow: 'var(--btn-primary-shadow)',
                    }}
                  >
                    <span>{t.actions.next}</span>
                    <span>→</span>
                  </button>
                )}

                {currentStep === 'summary' && (
                  <button
                    type="button"
                    onClick={handleSubmit}
                    disabled={isLoading}
                    className="px-6 py-2.5 rounded-lg text-xs font-bold tracking-wider uppercase transition-all flex items-center gap-2 shadow-xl disabled:opacity-50 disabled:cursor-not-allowed"
                    style={{
                      background: mode === 'create' ? 'var(--btn-primary-bg)' : 'var(--btn-gold-bg)',
                      border:
                        mode === 'create'
                          ? '1px solid var(--btn-primary-border)'
                          : '1px solid var(--btn-gold-border)',
                      color: mode === 'create' ? 'var(--btn-primary-color)' : 'var(--btn-gold-color)',
                      boxShadow: mode === 'create' ? 'var(--btn-primary-shadow)' : 'var(--btn-gold-shadow)',
                    }}
                  >
                    {isLoading ? (
                      <span>{mode === 'create' ? t.actions.creating : t.actions.saving}</span>
                    ) : (
                      <span>{mode === 'create' ? t.actions.create : t.actions.save}</span>
                    )}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CampaignWizard;
