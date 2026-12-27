/**
 * Opens "Show a picture" from the head of every tab of "Handouts" (plan 07b):
 * loads only when the button is pressed (WorkspaceParts.tsx) and fetches the
 * keys itself.
 */
import { useEffect, useState } from 'react';
import IdentityGate from '../identity/IdentityGate';
import Alert from '../base/Alert';
import Dialog from '../base/Dialog';
import { useCampaignKeys } from '../campaign/workspace/useCampaignKeys';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/identity';
import '../../i18n/parts/presentation';
import type { Identity } from '../../lib/crypto/identity';
import { SHOW_PICTURE_EVENT } from '../../lib/ui/campaignEvents';
import PictureForm from './PictureForm';

export { styles } from './PictureForm';

interface Props {
  lang: Locale;
  userId: string;
  campaignId: string;
}

export default function ShowPicture(props: Props) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(SHOW_PICTURE_EVENT, show);
    return () => window.removeEventListener(SHOW_PICTURE_EVENT, show);
  }, []);
  if (!open) return null;
  return (
    <IdentityGate userId={props.userId} labels={getTranslations(props.lang).identity}>
      {(identity) => <Form {...props} identity={identity} onClose={() => setOpen(false)} />}
    </IdentityGate>
  );
}

function Form({ lang, campaignId, identity, onClose }: Props & { identity: Identity; onClose: () => void }) {
  const dictionary = getTranslations(lang);
  const { keys } = useCampaignKeys(campaignId, identity);
  if (!keys) return null;
  if (keys.keys.campaign && keys.dmKeypair) return <PictureForm lang={lang} context={{ campaignId, keys, identity }} onClose={onClose} />;
  return (
    <Dialog open title={dictionary.presentation.dialog.title} closeLabel={dictionary.ui.close} onClose={onClose}>
      <Alert tone="info">{dictionary.presentation.locked}</Alert>
    </Dialog>
  );
}
