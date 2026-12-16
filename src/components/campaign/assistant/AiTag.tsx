/**
 * AI tag (MCP server plan 20261215_plan_claude_mcp_server.md, decision D5):
 * marks campaign content the assistant created or extended (`ai` in the
 * encrypted payload, `src/lib/campaignContent/aiMark.ts`) for every reader.
 */
import Tag from '../../base/Tag';
import { getTranslations, type Locale } from '../../../i18n';

export default function AiTag({ lang, marked }: { lang: Locale; marked: boolean | undefined }) {
  if (!marked) return null;
  const t = getTranslations(lang).assistant;
  return (
    <Tag title={t.tagHint}>
      <span aria-hidden="true">{t.tag}</span>
      <span className="sr-only">{t.tagHint}</span>
    </Tag>
  );
}
