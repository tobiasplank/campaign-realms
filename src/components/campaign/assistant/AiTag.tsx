/**
 * AI tag (MCP server plan 20261215_plan_claude_mcp_server.md, decision D5,
 * stages of 2026-12-18): marks campaign content the assistant worked on (`ai`
 * in the encrypted payload, `src/lib/campaignContent/aiMark.ts`) for every
 * reader, with its stage (written, assisted, translated). Members who may edit
 * the content can remove the mark, e.g. after rewriting the text themselves
 * (`AiRemoveButton`, also on its own where the tag sits inside a button).
 */
import { useState } from 'react';
import Tag from '../../base/Tag';
import ConfirmButton from '../../base/ConfirmButton';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/aiMark';
import type { TranslationDictionary } from '../../../i18n/en';
import type { AiMarked } from '../../../lib/campaignContent/aiMark';
import { showToast } from '../../../lib/ui/toast';

interface AiTagProps {
  lang: Locale;
  marked: AiMarked['ai'];
  /** Stores the content without the mark; only for readers who may edit it. `false`: it failed and told the reader already */
  onRemove?: () => Promise<boolean | void>;
}

/** The tag alone, for views that hold the dictionary (rules content of characters) */
export function AiStageTag({ labels, marked }: { labels: TranslationDictionary['aiMark']; marked: AiMarked['ai'] }) {
  if (!marked) return null;
  return (
    // On a picture it would take over the shadow of the title, and the ground of the button beside it would lie on its end
    <Tag title={labels.tagHints[marked]} className="relative z-10 text-shadow-none">
      <span aria-hidden="true">{labels.tags[marked]}</span>
      <span className="sr-only">{labels.tagHints[marked]}</span>
    </Tag>
  );
}

export default function AiTag({ lang, marked, onRemove }: AiTagProps) {
  if (!marked) return null;
  const tag = <AiStageTag labels={getTranslations(lang).aiMark} marked={marked} />;
  if (!onRemove) return tag;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {tag}
      <AiRemoveButton lang={lang} marked={marked} onRemove={onRemove} />
    </span>
  );
}

/** The mark as a sentence, where an entry stands open: how the assistant took part, and the removal in words */
export function AiNote({ lang, marked, onRemove }: AiTagProps) {
  if (!marked) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      <p className="text-2xs text-fg-secondary">{getTranslations(lang).aiMark.tagHints[marked]}</p>
      {onRemove && <AiRemoveButton lang={lang} marked={marked} onRemove={onRemove} inWords />}
    </div>
  );
}

/** The removal alone: asks once more, then stores the content without the mark */
export function AiRemoveButton({ lang, marked, onRemove, inWords = false }: { lang: Locale; marked: AiMarked['ai']; onRemove: () => Promise<boolean | void>; inWords?: boolean }) {
  const [busy, setBusy] = useState(false);
  if (!marked) return null;
  const t = getTranslations(lang).aiMark;
  const remove = async () => {
    setBusy(true);
    try {
      if ((await onRemove()) !== false) showToast(t.tagRemoved, 'success');
    } catch (err) {
      console.error('[assistant] Removing the AI tag failed:', err);
      showToast(t.removeTagFailed, 'danger');
    } finally {
      setBusy(false);
    }
  };
  if (inWords) {
    return (
      <ConfirmButton size="sm" variant="ghost" confirmLabel={t.removeTagConfirm} busy={busy} onConfirm={remove}>
        {t.removeTag}
      </ConfirmButton>
    );
  }
  return (
    <ConfirmButton size="sm" variant="ghost" icon="close" ariaLabel={t.removeTag} confirmLabel={t.removeTagConfirm} busy={busy} onConfirm={remove}>
      <span className="sr-only">{t.removeTag}</span>
    </ConfirmButton>
  );
}
