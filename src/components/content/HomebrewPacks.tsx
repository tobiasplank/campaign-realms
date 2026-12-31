/**
 * Homebrew packages in the campaign content area: ready-made homebrew
 * content a DM role adds as the campaign's own items. The repair material
 * package works without the item condition house rule (more shop goods)
 * and is added by the material rule too.
 */
import { useState } from 'react';
import Button from '../base/Button';
import Tag from '../base/Tag';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import { MATERIAL_PACK, missingMaterials } from '../../lib/items/materials';
import { addMaterialPack } from '../../lib/items/materialStore';
import { materialTexts } from '../../lib/items/materialTexts';
import type { ContentWorkspace } from './workspace';
import '../../i18n/parts/library';
import '../../styles/campaign-setup.css';

export default function HomebrewPacks({ workspace, onAdded }: { workspace: ContentWorkspace; onAdded: () => void }) {
  const t = workspace.dictionary.contentManager.packs;
  const [busy, setBusy] = useState(false);
  const missing = missingMaterials(workspace.library.entries.filter((entry) => entry.kind === 'item').map((entry) => ({ data: entry.payload.data })));

  const add = async () => {
    setBusy(true);
    try {
      const count = await addMaterialPack(workspace.campaignId, workspace.keys, workspace.identity, await materialTexts());
      showToast(formatMessage(t.added, { count }));
      onAdded();
    } catch (err) {
      console.error('[content] Adding the repair materials failed:', err);
      showToast(t.failed, 'danger');
    } finally {
      setBusy(false);
    }
  };

  const all = MATERIAL_PACK.length;
  return (
    <section className="space-y-2" aria-labelledby="content-packs">
      <h3 id="content-packs" className="font-serif text-xl font-medium">
        {t.heading}
      </h3>
      <div className="realm-surface flex items-center gap-3 px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold">{t.materials}</p>
          <p className="text-2xs text-fg-secondary">{missing.length === 0 ? formatMessage(t.allThere, { count: all }) : missing.length === all ? formatMessage(t.materialsText, { count: all }) : formatMessage(t.someThere, { count: all - missing.length, total: all })}</p>
        </div>
        {missing.length === 0 ? (
          <Tag variant="success">{t.complete}</Tag>
        ) : (
          <Button size="sm" busy={busy} disabled={busy} onClick={() => void add()}>
            {missing.length === all ? t.add : formatMessage(t.addMissing, { count: missing.length })}
          </Button>
        )}
      </div>
    </section>
  );
}
