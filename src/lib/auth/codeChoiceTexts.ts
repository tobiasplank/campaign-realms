/** Texts of connecting an app and of its recovery codes: for the registration (onboarding/code.astro, onboarding/mfa.astro) and the settings (pages/settings/app.astro, codes.astro) */
import type { TranslationDictionary } from '../../i18n/en';

export const codeChoiceTexts = ({ auth, settings: { networkError, codes, appSetup } }: Pick<TranslationDictionary, 'auth' | 'settings'>) => ({
  codeLabels: { codeField: auth.codeField, mfaChallenge: auth.mfaChallenge },
  shared: { ...appSetup, fileHeader: codes.fileHeader, fileFooter: codes.fileFooter, codesCopied: codes.copied, offline: networkError },
});

export type CodeChoiceTexts = ReturnType<typeof codeChoiceTexts>;
export type CodeChoiceLabels = TranslationDictionary['auth']['codeChoice'];
