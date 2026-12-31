/**
 * The member's picture (plan documentation/20261219_plan_ui_feedback_round.md,
 * 2.1): chosen, cut and turned in the browser, scaled to 256 px and stored in
 * 'user-avatars' (pages/api/user/avatar.ts).
 */
import '../../styles/settings.css';
import { useEffect, useRef, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import { later } from '../base/Later';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/imageUpload';
import '../../i18n/parts/settings';
import { fetchWire } from '../../lib/api/client';
import { bool, nullable, obj, str } from '../../lib/api/wire';
import { compressCropToWebP, isImageFile } from '../../lib/images/compressor';
import { defaultCrop, type ImageCrop } from '../../lib/images/crop';
import { turnedLeft } from '../../lib/images/turn';
import { ServerMessageError, shownMessage } from '../../lib/ui/serverMessage';
import { showToast } from '../../lib/ui/toast';

const ImageCropEditor = later(() => import('../base/ImageCropEditor'), { spinner: true });

const EDGE = 256;
const FILE_MAX = 5 * 1024 * 1024;

interface Chosen {
  file: File;
  url: string;
  /** Width by height */
  aspect: number;
}

async function readPicture(file: File): Promise<Chosen> {
  const { width, height } = await createImageBitmap(file).then((bitmap) => {
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return size;
  });
  return { file, url: URL.createObjectURL(file), aspect: width / height };
}

const showInHeader = (url: string) => document.querySelectorAll<HTMLImageElement>('[data-profile-avatar]').forEach((picture) => (picture.src = url));

export default function ProfilePicture({ lang, name, avatarUrl }: { lang: Locale; name: string; avatarUrl: string | null }) {
  const dictionary = getTranslations(lang);
  const t = dictionary.settings.picture;
  const input = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState(avatarUrl);
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [crop, setCrop] = useState<ImageCrop | undefined>();
  const [refused, setRefused] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => (chosen ? () => URL.revokeObjectURL(chosen.url) : undefined), [chosen]);

  const take = async (file: File) => {
    try {
      setChosen(await readPicture(file));
      setCrop(undefined);
    } catch {
      // No picture, or one the browser can't read
      setChosen(null);
      setRefused(true);
    }
  };
  const choose = (file: File | undefined) => {
    if (!file) return;
    const fits = isImageFile(file) && file.size <= FILE_MAX;
    setRefused(!fits);
    if (fits) void take(file);
  };

  const send = async (init: RequestInit) => {
    const answer = await fetchWire('/api/user/avatar', init, obj({ success: bool, url: nullable(str) }), (status, message) => new ServerMessageError(message ?? '', status));
    setUrl(answer.url);
    if (answer.url) showInHeader(answer.url);
    showToast(answer.url ? t.saved : t.removed);
  };
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch (err) {
      console.error('[settings] Saving the picture failed:', err instanceof ServerMessageError ? err.status : 'unknown');
      showToast(shownMessage(err, t.failed), 'danger');
    }
    setBusy(false);
  };
  const upload = ({ file, aspect }: Chosen) =>
    run(async () => {
      const form = new FormData();
      form.append('file', await compressCropToWebP(file, crop ?? defaultCrop(aspect, 1), EDGE));
      await send({ method: 'POST', body: form });
      setChosen(null);
    });

  const browse = () => input.current?.click();
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4">
        {url ? (
          <img src={url} alt="" className="realm-settings-face" />
        ) : (
          <span className="realm-settings-face" aria-hidden="true">
            {name.slice(0, 1).toLocaleUpperCase(lang)}
          </span>
        )}
        <div className="min-w-0">
          <p className="truncate font-serif text-2xl font-semibold leading-tight">{name}</p>
          <p className="text-xs text-fg-secondary">{dictionary.settings.profile.seen}</p>
          <div className="-ml-3 flex flex-wrap">
            <Button size="sm" busy={busy && !chosen} disabled={busy} onClick={browse}>
              {url ? t.change : t.upload}
            </Button>
            {url && (
              <Button variant="danger" size="sm" disabled={busy} onClick={() => void run(() => send({ method: 'DELETE' }))}>
                {t.remove}
              </Button>
            )}
          </div>
        </div>
      </div>
      {refused && (
        <Alert
          tone="warning"
          icon="image"
          action={
            <Button size="sm" onClick={browse}>
              {t.other}
            </Button>
          }
        >
          {t.invalid}
        </Alert>
      )}
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          choose(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
      <Dialog open={chosen !== null} unsaved title={t.cropTitle} closeLabel={dictionary.ui.close} onClose={() => setChosen(null)}>
        {chosen && (
          <div className="realm-settings-crop text-center">
            <ImageCropEditor
              key={chosen.url}
              src={chosen.url}
              alt=""
              uses={['avatar']}
              value={crop ? { avatar: crop } : {}}
              onChange={({ avatar }) => setCrop(avatar)}
              labels={dictionary.imageUpload}
              hint={t.cropHint}
              bare
            />
            <div className="mt-2 flex justify-end">
              <Button icon="rotate-ccw" disabled={busy} onClick={() => void run(async () => take(await turnedLeft(chosen.file)))}>
                {t.turn}
              </Button>
            </div>
            <div className="realm-settings__ways">
              <Button variant="primary" busy={busy} onClick={() => void upload(chosen)}>
                {busy ? t.uploading : t.apply}
              </Button>
              <Button variant="ghost" onClick={() => setChosen(null)}>
                {dictionary.ui.cancel}
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
