/**
 * Homebrew packages in the campaign content area: ready-made homebrew
 * content a DM role adds as the campaign's own items. The repair material
 * package works without the item condition house rule (more shop goods)
 * and is added by the material rule too.
 */
import { useState } from 'react';
import Button from '../base/Button';
import Icon from '../base/Icon';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import { MATERIAL_PACK, missingMaterials } from '../../lib/items/materials';
import { addMaterialPack } from '../../lib/items/materialStore';
import { materialTexts } from '../../lib/items/materialTexts';
import type { ContentWorkspace } from './workspace';
import '../../i18n/parts/library';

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

  return (
    <section className="space-y-3" aria-labelledby="content-packs">
      <div className="space-y-1">
        <h2 id="content-packs" className="font-serif text-lg font-bold text-heading">
          {t.heading}
        </h2>
        <p className="max-w-3xl text-xs text-fg-muted">{t.intro}</p>
      </div>
      <div className="flex flex-wrap items-start gap-3 rounded-xl border border-line-subtle realm-surface p-4">
        <Icon name="wrench" className="mt-0.5 shrink-0 text-gold" />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="font-semibold text-fg">{t.materials}</p>
          <p className="max-w-3xl text-xs text-fg-secondary">{t.materialsText}</p>
        </div>
        {missing.length === 0 ? (
          <span className="inline-flex items-center gap-1 text-xs text-fg-muted">
            <Icon name="check" />
            {t.complete}
          </span>
        ) : (
          <Button size="sm" variant="secondary" icon="plus" busy={busy} disabled={busy} onClick={() => void add()}>
            {missing.length === MATERIAL_PACK.length ? t.add : formatMessage(t.addMissing, { count: missing.length })}
          </Button>
        )}
      </div>
    </section>
  );
}
