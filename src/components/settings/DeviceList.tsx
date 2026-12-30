/** Where the account is signed in; every other device can be signed out on its own, or all of them at once */
import '../../styles/settings.css';
import { useState } from 'react';
import Button from '../base/Button';
import SignOutEverywhere from './SignOutEverywhere';
import When from './When';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/settings';
import { readAnswer } from '../../lib/api/client';
import { apiFetch } from '../../lib/api/request';
import { formatMessage } from '../../lib/ui/format';
import { ServerMessageError, shownMessage } from '../../lib/ui/serverMessage';
import { showToast } from '../../lib/ui/toast';
import { agoWords } from '../../lib/ui/when';

export interface ListedDevice {
  id: string;
  current: boolean;
  name: string;
  country: string | null;
  usedAt: string;
}

export default function DeviceList({ lang, userId, devices, now }: { lang: Locale; userId: string; devices: readonly ListedDevice[] | null; now: string }) {
  const t = getTranslations(lang).settings.devices;
  const [gone, setGone] = useState<readonly string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  const signOut = async ({ id, name }: ListedDevice) => {
    setBusy(id);
    try {
      const response = await apiFetch('/api/auth/devices', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) });
      if (!response.ok) throw new ServerMessageError((await readAnswer(response)).text('error') ?? '', response.status);
      setGone((before) => [...before, id]);
      showToast(formatMessage(t.signedOut, { device: name }));
    } catch (err) {
      console.error('[auth] Signing out a device failed:', err instanceof ServerMessageError ? err.status : 'unknown');
      showToast(shownMessage(err, t.signOutFailed), 'danger');
    }
    setBusy(null);
  };

  return (
    <div className="space-y-2">
      {devices ? (
        <ul className="realm-surface realm-list-rule realm-settings-rows">
          {devices
            .filter(({ id }) => !gone.includes(id))
            .map((device) => (
              <li key={device.id}>
                <span className="realm-settings-rows__words">
                  {device.name}
                  <span className="realm-settings-rows__detail">
                    <When
                      at={device.usedAt}
                      now={now}
                      words={(at, today, zone) => {
                        const detail = device.current ? t.active : formatMessage(t.used, { when: agoWords(at, today, lang, zone) });
                        return device.country ? formatMessage(t.place, { detail, country: device.country }) : detail;
                      }}
                    />
                  </span>
                </span>
                {device.current ? (
                  <span className="realm-settings-rows__end">{t.current}</span>
                ) : (
                  <Button variant="danger" size="sm" className="-mr-2.5" busy={busy === device.id} disabled={busy !== null} aria-label={formatMessage(t.signOutOf, { device: device.name })} onClick={() => void signOut(device)}>
                    {t.signOut}
                  </Button>
                )}
              </li>
            ))}
        </ul>
      ) : (
        <p className="text-fg-secondary">{t.loadFailed}</p>
      )}
      <p className="text-xs text-fg-secondary">{t.note}</p>
      <div className="-ml-3">
        <SignOutEverywhere lang={lang} userId={userId} />
      </div>
    </div>
  );
}
