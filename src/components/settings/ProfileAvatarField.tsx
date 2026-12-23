/**
 * Profile picture in the account settings (plan
 * documentation/20261219_plan_ui_feedback_round.md, 2.1): upload, replace or
 * remove. The browser cuts the largest centered square and scales it to
 * 256 px WebP before the upload; the server stores it in 'user-avatars'.
 */
import { apiFetch } from '../../lib/api/request';
import { useRef, useState } from 'react';
import UserAvatar from '../base/UserAvatar';
import Icon from '../base/Icon';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/settings';
import { compressSquareToWebP, isImageFile } from '../../lib/images/compressor';

const AVATAR_SIZE = 256;

interface Props {
  lang: Locale;
  name: string;
  avatarUrl: string | null;
}

export default function ProfileAvatarField({ lang, name, avatarUrl }: Props) {
  const t = getTranslations(lang).settings.account.avatar;
  const input = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState<string | null>(avatarUrl);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  /** Profile picture in the navbar of this page, so the change shows without a reload */
  const syncNavbar = (next: string | null) => {
    for (const img of document.querySelectorAll<HTMLImageElement>('[data-profile-avatar]')) {
      if (next) img.src = next;
    }
  };

  const send = async (init: RequestInit) => {
    setBusy(true);
    setMessage(null);
    try {
      const response = await apiFetch('/api/user/avatar', init);
      const body = (await response.json().catch(() => null)) as { success?: boolean; url?: string | null; error?: string } | null;
      if (!response.ok || !body?.success) throw new Error(body?.error || t.failed);
      setUrl(body.url ?? null);
      syncNavbar(body.url ?? null);
      setMessage({ tone: 'success', text: body.url ? t.saved : t.removed });
    } catch (err) {
      setMessage({ tone: 'danger', text: err instanceof Error && err.message ? err.message : t.failed });
    } finally {
      setBusy(false);
    }
  };

  const upload = async (file: File | undefined) => {
    if (!file) return;
    if (!isImageFile(file)) {
      setMessage({ tone: 'danger', text: t.invalid });
      return;
    }
    let square: File;
    try {
      square = await compressSquareToWebP(file, AVATAR_SIZE);
    } catch {
      setMessage({ tone: 'danger', text: t.invalid });
      return;
    }
    const form = new FormData();
    form.append('file', square);
    await send({ method: 'POST', body: form });
  };

  return (
    <div className="flex flex-wrap items-center gap-5">
      <UserAvatar src={url} name={name} size="xl" ring="accent" />
      <div className="min-w-0 flex-1 space-y-2">
        <div>
          <p className="text-sm font-semibold text-fg">{t.title}</p>
          <p className="text-xs text-fg-muted">{t.hint}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="realm-btn realm-btn--secondary realm-btn--sm" disabled={busy} onClick={() => input.current?.click()}>
            <Icon name={busy ? 'loader' : 'upload'} className={busy ? 'animate-spin' : ''} />
            {busy ? t.uploading : url ? t.change : t.upload}
          </button>
          {url && (
            <button type="button" className="realm-btn realm-btn--ghost realm-btn--sm" disabled={busy} onClick={() => void send({ method: 'DELETE' })}>
              <Icon name="trash" />
              {t.remove}
            </button>
          )}
        </div>
        {message && (
          <p role="status" className={`text-xs ${message.tone === 'success' ? 'text-success' : 'text-danger'}`}>
            {message.text}
          </p>
        )}
        <input
          ref={input}
          type="file"
          accept="image/*"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => {
            void upload(event.target.files?.[0]);
            event.target.value = '';
          }}
        />
      </div>
    </div>
  );
}
