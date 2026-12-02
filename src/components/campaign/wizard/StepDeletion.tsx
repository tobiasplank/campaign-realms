import React, { useState } from 'react';

interface StepDeletionProps {
  campaignId?: string;
  campaignTitle: string;
  i18n: any;
  onSuccess?: () => void;
}

export const StepDeletion: React.FC<StepDeletionProps> = ({
  campaignId,
  campaignTitle,
  i18n,
  onSuccess,
}) => {
  const t = i18n.campaignWizard.deletion;
  const [typedTitle, setTypedTitle] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const targetTitle = campaignTitle.trim();
  const isMatch = typedTitle.trim().toLowerCase() === targetTitle.toLowerCase();

  const handleDelete = async () => {
    if (!isMatch || !campaignId || isDeleting) return;

    setIsDeleting(true);
    setErrorMessage(null);

    try {
      const res = await fetch(`/api/campaigns/${campaignId}/settings`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmTitle: typedTitle.trim() }),
      });

      const json = await res.json();

      if (!res.ok || !json.success) {
        throw new Error(json.error || t.error);
      }

      setSuccessMessage(t.success);

      if (onSuccess) {
        onSuccess();
      }

      // Short pause so user sees feedback, then redirect to dashboard
      setTimeout(() => {
        window.location.href = '/dashboard';
      }, 1000);
    } catch (err: any) {
      console.error('Campaign deletion error:', err);
      setErrorMessage(err?.message || t.error);
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {/* Danger Zone Header - Subdued & Professional */}
      <div className="pb-3 border-b border-slate-800/80">
        <div className="flex items-center gap-2">
          <h3 className="text-base font-serif font-bold text-slate-200 tracking-wide">
            {t.title}
          </h3>
          <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-red-950/40 border border-red-900/40 text-red-400">
            {t.navLabel}
          </span>
        </div>
        <p className="text-xs text-slate-400 mt-0.5">
          {t.onlyOwnerWarning}
        </p>
      </div>

      {/* Warning Notice Card - Subtle Danger Accent */}
      <div className="p-3.5 rounded-xl bg-slate-900/50 border border-red-950/60 text-slate-300 text-xs leading-relaxed flex items-start gap-3 shadow-sm">
        <span className="w-2 h-2 rounded-full bg-red-500/80 shrink-0 mt-1.5" />
        <p className="text-slate-300/90">{t.warning}</p>
      </div>

      {/* Feedback Messages */}
      {errorMessage && (
        <div className="p-3 rounded-lg bg-red-950/50 border border-red-800/60 text-red-200 text-xs flex items-center gap-2">
          <span>{errorMessage}</span>
        </div>
      )}

      {successMessage && (
        <div className="p-3 rounded-lg bg-emerald-950/50 border border-emerald-800/60 text-emerald-200 text-xs flex items-center gap-2">
          <span>{successMessage}</span>
        </div>
      )}

      {/* Confirmation Input Card */}
      <div className="p-4 rounded-xl bg-slate-900/40 border border-slate-800 space-y-3">
        <label className="block text-xs font-semibold text-slate-300">
          {t.confirmPrompt}
        </label>

        <div className="p-2.5 rounded-lg bg-slate-950/80 border border-slate-800/80 flex items-center justify-between">
          <span className="text-xs text-slate-400 font-mono select-none">{t.targetLabel}</span>
          <span className="text-xs font-bold font-mono text-amber-200/90 tracking-wide select-all">
            {targetTitle}
          </span>
        </div>

        <input
          type="text"
          value={typedTitle}
          onChange={(e) => {
            setTypedTitle(e.target.value);
            setErrorMessage(null);
          }}
          disabled={isDeleting || !!successMessage}
          placeholder={t.inputPlaceholder}
          className="w-full px-3.5 py-2.5 rounded-lg text-xs bg-slate-950 border border-slate-700/70 text-white placeholder-slate-500 focus:outline-none focus:border-red-500/60 transition-colors font-mono"
        />

        {typedTitle.length > 0 && !isMatch && (
          <p className="text-[11px] text-amber-400/80">
            {t.nameMismatch}
          </p>
        )}
      </div>

      {/* Deletion Action Button */}
      <div className="pt-2 flex justify-end">
        <button
          type="button"
          onClick={handleDelete}
          disabled={!isMatch || isDeleting || !!successMessage}
          className="px-5 py-2.5 rounded-xl text-xs font-bold tracking-wider uppercase transition-all flex items-center gap-2 shadow-md disabled:opacity-40 disabled:cursor-not-allowed bg-red-950/60 hover:bg-red-900/80 border border-red-800/60 text-red-200 hover:text-white hover:border-red-700"
        >
          {isDeleting ? (
            <span>{t.deletingButton}</span>
          ) : (
            <span>{t.deleteButton}</span>
          )}
        </button>
      </div>
    </div>
  );
};

export default StepDeletion;
