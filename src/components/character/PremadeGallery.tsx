/**
 * Premade characters (phase 12): ready-to-play SRD templates. Choosing one
 * opens the character wizard with the template's build, name and story; the
 * saved character is encrypted and owned by the player like any other.
 */
import { useMemo, useState } from 'react';
import { withRules } from '../base/withRules';
import DetailDrawer from '../base/DetailDrawer';
import Icon from '../base/Icon';
import CharacterSheetView, { AbilityGrid } from './CharacterSheetView';
import { createRulesLabels } from './labels';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/advancing';
import '../../i18n/parts/base';
import '../../i18n/parts/characterWizard';
import '../../i18n/parts/characters';
import { formatMessage } from '../../lib/ui/format';
import { localize } from '../../lib/srd/content';
import { createRulesContent, type ContentSource } from '../../lib/rules/srd521/content';
import { deriveCharacterSheet } from '../../lib/rules/srd521/derive';
import { STORY_FIELDS } from '../../lib/rules/srd521/parse';
import type { PremadeCharacter } from '../../lib/premade/premade';
import { NEW_CHARACTER_PATH } from '../../lib/characters/paths';
import { campaignWelcomePath } from '../../lib/campaign/invites';

interface PremadeGalleryProps {
  lang: Locale;
  sources: ContentSource[];
  premades: PremadeCharacter[];
  /** Campaign the character joins (`?campaign=`), forwarded to the wizard */
  campaign: { publicId: string; title: string } | null;
}

/**
 * Wizard link of a template, keeping the campaign. Without a campaign the
 * wizard opens at the details (name and story); in a campaign it starts with
 * the adventuring parties.
 */
export function premadeWizardPath(slug: string, campaignPublicId: string | null): string {
  const params = new URLSearchParams({ premade: slug });
  if (campaignPublicId) params.set('campaign', campaignPublicId);
  else params.set('step', 'details');
  return `${NEW_CHARACTER_PATH}?${params.toString()}`;
}

function PremadeGallery({ lang, sources, premades, campaign }: PremadeGalleryProps) {
  const dictionary = getTranslations(lang);
  const t = dictionary.premade;
  const content = useMemo(() => createRulesContent(sources), [sources]);
  const labels = useMemo(() => createRulesLabels(dictionary, lang, content), [dictionary, lang, content]);
  const entries = useMemo(
    () => premades.map((premade) => ({ premade, name: localize(premade.name, lang), sheet: deriveCharacterSheet(premade.build, content) })),
    [premades, lang, content],
  );
  const [opened, setOpened] = useState<string | null>(null);
  const detail = entries.find((entry) => entry.premade.slug === opened) ?? null;
  const fields = dictionary.characterWizard.detailsStep.fields;
  const lineOf = (entry: (typeof entries)[number]) =>
    [
      labels.entry('species', entry.premade.build.species),
      labels.classes(entry.sheet.classes),
      formatMessage(dictionary.characters.card.level, { level: entry.sheet.level }),
    ]
      .filter(Boolean)
      .join(' · ');
  const createOwn = campaign ? `${NEW_CHARACTER_PATH}?campaign=${encodeURIComponent(campaign.publicId)}` : NEW_CHARACTER_PATH;

  return (
    <div className="space-y-6">
      <a href={campaign ? campaignWelcomePath(campaign.publicId) : '/dashboard'} className="inline-flex items-center gap-1.5 text-xs text-fg-muted hover:text-fg">
        <Icon name="arrow-left" />
        {campaign ? t.backCampaign : t.back}
      </a>
      <header className="space-y-2">
        <h1 className="font-serif text-2xl font-bold text-heading">{t.title}</h1>
        <p className="text-sm text-fg-secondary">{t.text}</p>
        {campaign && <p className="text-xs text-fg-muted">{formatMessage(t.campaignText, { campaign: campaign.title })}</p>}
      </header>

      {entries.length === 0 ? (
        <p className="text-sm text-fg-muted">{t.empty}</p>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {entries.map((entry) => (
            <li key={entry.premade.slug} className="flex flex-col gap-3 p-4 rounded-xl border border-line realm-surface">
              <div>
                <h2 className="font-serif font-bold text-lg text-fg">{entry.name}</h2>
                <p className="text-xs text-fg-muted">{lineOf(entry)}</p>
              </div>
              <p className="text-sm text-fg-secondary">{localize(entry.premade.summary, lang)}</p>
              <AbilityGrid sheet={entry.sheet} labels={labels} />
              <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line-subtle">
                <button
                  type="button"
                  className="realm-details-link"
                  aria-label={formatMessage(t.detailsLabel, { name: entry.name })}
                  onClick={() => setOpened(entry.premade.slug)}
                >
                  <Icon name="info" />
                  {dictionary.ui.details}
                </button>
                <a
                  className="realm-btn realm-btn--primary realm-btn--sm"
                  href={premadeWizardPath(entry.premade.slug, campaign?.publicId ?? null)}
                  aria-label={formatMessage(t.useLabel, { name: entry.name })}
                >
                  <Icon name="user-check" />
                  {t.use}
                </a>
              </div>
            </li>
          ))}
        </ul>
      )}

      <p className="text-xs text-fg-muted">
        <a href={createOwn} className="underline hover:text-fg">
          {t.createOwn}
        </a>
      </p>

      {detail && (
        <DetailDrawer
          open
          title={detail.name}
          subtitle={lineOf(detail)}
          onClose={() => setOpened(null)}
          closeLabel={dictionary.ui.close}
          footer={
            <a className="realm-btn realm-btn--primary realm-btn--sm" href={premadeWizardPath(detail.premade.slug, campaign?.publicId ?? null)}>
              <Icon name="user-check" />
              {t.use}
            </a>
          }
        >
          <div className="space-y-6">
            <p className="text-sm text-fg-secondary">{localize(detail.premade.summary, lang)}</p>
            <CharacterSheetView sheet={detail.sheet} content={content} labels={labels} dictionary={dictionary} />
            <section className="space-y-3">
              <h3 className="font-serif font-bold text-heading">{t.storyHeading}</h3>
              <dl className="space-y-2 text-sm">
                {STORY_FIELDS.filter((field) => detail.premade.story[field]).map((field) => (
                  <div key={field}>
                    <dt className="text-2xs font-semibold text-fg-muted">{fields[field]}</dt>
                    <dd className="text-fg-secondary">{localize(detail.premade.story[field]!, lang)}</dd>
                  </div>
                ))}
              </dl>
            </section>
          </div>
        </DetailDrawer>
      )}
    </div>
  );
}

export default withRules(PremadeGallery);
