/** Texts CodeChoice.tsx shares with the settings, for both pages that show it (onboarding/code.astro, onboarding/mfa.astro) */
import type { TranslationDictionary } from '../../i18n/en';

export const codeChoiceTexts = ({ auth, settings: { account } }: Pick<TranslationDictionary, 'auth' | 'settings'>) => ({
  codeLabels: { codeField: auth.codeField, mfaChallenge: auth.mfaChallenge },
  shared: {
    fileHeader: account.recoveryCodesFileHeader,
    fileFooter: account.recoveryCodesFileFooter,
    keyCopied: account.copiedKey,
    codesCopied: account.codesCopied,
    copyFailed: account.copyFailed,
    qrAlt: account.scanQrAlt,
    startFailed: account.mfaEnrollError,
    codeFormat: account.mfaCodeFormatError,
    codeWrong: account.mfaInvalidCode,
    offline: account.networkError,
  },
});
