/** Who besides the DM roles may change the summary and text of an entry (phase P4c): a row for each, more in a dialog */
import { useState } from 'react';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import Icon from '../base/Icon';
import PictureRow from '../base/PictureRow';
import AudiencePicker from './AudiencePicker';
import type { CodexLabels, SecretView } from './shared';
import { formatMessage } from '../../lib/ui/format';
import { audienceKey, parseAudience } from '../../lib/wiki/audience';
import '../../styles/campaign.css';

interface WriteRightsProps {
  t: CodexLabels;
  /** An audience key; 'gm' when nobody else may write */
  value: string;
  onChange: (value: string) => void;
  secretView: SecretView;
  closeLabel: string;
}

export default function WriteRights({ t, value, onChange, secretView, closeLabel }: WriteRightsProps) {
  const e = t.editors;
  const [open, setOpen] = useState(false);
  const chosen = parseAudience(value);
  const rows = (['parties', 'characters'] as const).flatMap((field) => chosen[field].map((id) => ({ field, id, name: secretView.labelOf(audienceKey({ parties: [], characters: [], [field]: [id] })) })));
  return (
    <section className="space-y-2">
      <h2 className="realm-section-title">{e.title}</h2>
      {rows.length > 0 ? (
        <ul className="realm-surface realm-list-rule realm-picture-rows">
          {rows.map(({ field, id, name }) => (
            <PictureRow
              key={id}
              picture={<Icon name={field === 'parties' ? 'users' : 'pencil'} className="mx-1 shrink-0 text-2xl" />}
              name={name}
              detail={e.may}
              end={<Button type="button" variant="ghost" icon="close" aria-label={formatMessage(e.remove, { name })} onClick={() => onChange(audienceKey({ ...chosen, [field]: chosen[field].filter((other) => other !== id) }))} />}
            />
          ))}
        </ul>
      ) : (
        <p className="text-fg-secondary">{e.none}</p>
      )}
      <div className="flex justify-center">
        <Button type="button" variant="ghost" icon="plus" aria-haspopup="dialog" onClick={() => setOpen(true)}>
          {e.add}
        </Button>
      </div>
      {open && (
        <Dialog
          open
          title={e.title}
          onClose={() => setOpen(false)}
          closeLabel={closeLabel}
          footer={
            <Button type="button" variant="primary" onClick={() => setOpen(false)}>
              {t.editor.done}
            </Button>
          }
        >
          <AudiencePicker value={value} onChange={onChange} options={secretView.options} t={t.audience} hint={e.hint} />
        </Dialog>
      )}
    </section>
  );
}
