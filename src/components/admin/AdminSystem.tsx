/**
 * Admin area: switches of the platform and the text of the maintenance page
 * (redesign, stage 11). Before a change that shuts members out, a question
 * names what happens.
 */
import { useState, type SubmitEvent } from 'react';
import Button from '../base/Button';
import TextField from '../base/TextField';
import Toggle from '../base/Toggle';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/admin';
import { closedBy, SETTING_SWITCHES, type SettingSwitches } from '../../lib/admin/settings';
import { ServerMessageError } from '../../lib/ui/serverMessage';
import { showFailure, showToast } from '../../lib/ui/toast';
import '../../styles/admin.css';
import { postAdmin } from './adminFetch';
import AdminQuestion from './AdminQuestion';
import { useUnsaved } from './useUnsaved';

const MESSAGE_MAX = 500;

export default function AdminSystem({ settings, message: storedMessage, lang }: { settings: SettingSwitches; message: string; lang: Locale }) {
  const labels = getTranslations(lang).admin;
  const text = labels.systemSection;
  const [saved, setSaved] = useState({ switches: settings, message: storedMessage });
  const [switches, setSwitches] = useState(settings);
  const [message, setMessage] = useState(storedMessage);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);

  const changed = SETTING_SWITCHES.filter((key) => switches[key] !== saved.switches[key]);
  const newMessage = message.trim() !== saved.message.trim();
  useUnsaved(changed.length > 0 || newMessage);
  const closed = closedBy(saved.switches, switches);

  const save = async () => {
    setBusy(true);
    try {
      // Only what changed, so another admin's switch stays as it is; everything when nothing did
      const all = changed.length === 0 && !newMessage;
      const payload = { ...Object.fromEntries((all ? SETTING_SWITCHES : changed).map((key) => [key, switches[key]])), ...(all || newMessage ? { maintenance_message: message.trim() } : {}) };
      const result = await postAdmin('/api/admin/settings', payload);
      if (!result.ok) {
        showFailure(new ServerMessageError(result.message ?? '', result.status), labels.messages.settingsError);
        return;
      }
      setSaved({ switches, message });
      setAsking(false);
      showToast(labels.messages.settingsSaved, 'success');
    } catch (err) {
      console.error('[admin] Saving the settings failed:', err instanceof Error ? err.name : 'unknown');
      showToast(labels.messages.settingsError, 'danger');
    } finally {
      setBusy(false);
    }
  };

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (closed.length > 0) setAsking(true);
    else void save();
  };

  const rows = {
    maintenance_mode: [text.maintenanceModeLabel, text.maintenanceModeDesc],
    registration_open: [text.registrationOpenLabel, text.registrationOpenDesc],
    auth_enabled: [text.authEnabledLabel, text.authEnabledDesc],
    password_auth_allowed: [text.passwordAuthLabel, text.passwordAuthDesc],
    mfa_enforced_globally: [text.mfaEnforcedLabel, text.mfaEnforcedDesc],
  } as const;
  const warnings = { maintenance_mode: text.askMaintenance, auth_enabled: text.askSignIn, password_auth_allowed: text.askPassword } as const;

  return (
    <form onSubmit={submit} className="grid items-start gap-x-8 gap-y-6 lg:grid-cols-2">
      <div role="group" aria-label={text.switches} className="realm-surface realm-list-rule px-4">
        {SETTING_SWITCHES.map((key) => (
          <div key={key} className="py-3">
            <Toggle checked={switches[key]} onChange={(on) => setSwitches((current) => ({ ...current, [key]: on }))} label={rows[key][0]} description={rows[key][1]} />
          </div>
        ))}
      </div>
      <section>
        <h2 className="realm-on-picture mb-2 font-serif text-2xl text-heading">{text.maintenancePage}</h2>
        <TextField label={text.maintenanceMsgLabel} value={message} onChange={setMessage} rows={4} maxLength={MESSAGE_MAX} placeholder={text.maintenanceMsgPlaceholder} hint={text.maintenanceMsgHint} />
      </section>
      <div className="realm-admin__action">
        <Button type="submit" variant="primary" busy={busy && !asking}>
          {text.saveSettingsBtn}
        </Button>
      </div>
      <AdminQuestion open={asking} title={text.askTitle} label={text.askConfirm} cancelLabel={labels.cancel} closeLabel={labels.close} busy={busy} onConfirm={() => void save()} onClose={() => setAsking(false)}>
        {closed.map((key) => (
          <p key={key}>{warnings[key]}</p>
        ))}
      </AdminQuestion>
    </form>
  );
}
