/**
 * Premade characters (phase 12): ready-to-play SRD templates. Choosing one
 * opens the character wizard with the template's build, name and story; the
 * saved character is encrypted and owned by the player like any other.
 */
import { useMemo, useState } from 'react';
import { withRules } from '../base/withRules';
import ArtPicture from '../base/ArtPicture';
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
import { premadePortrait, type PremadeCharacter } from '../../lib/premade/premade';
import { NEW_CHARACTER_PATH } from '../../lib/characters/paths';
import '../../styles/choice.css';
import '../../styles/sheet.css';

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
  const [selected, setSelected] = useState<string | null>(null);
  const [opened, setOpened] = useState(false);
  const detail = entries.find((entry) => entry.premade.slug === selected) ?? entries[0];
  const fields = dictionary.characterWizard.detailsStep.fields;
  const lineOf = (entry: (typeof entries)[number]) => [labels.entry('species', entry.premade.build.species), labels.classes(entry.sheet.classes)].filter(Boolean).join(', ');
  const levelLine = (entry: (typeof entries)[number]) => `${lineOf(entry)}, ${formatMessage(dictionary.characters.card.level, { level: entry.sheet.level })}`;
  const createOwn = campaign ? `${NEW_CHARACTER_PATH}?campaign=${encodeURIComponent(campaign.publicId)}` : NEW_CHARACTER_PATH;
  const picture = (slug: string) => {
    const art = premadePortrait(slug);
    return art && <ArtPicture id={art} />;
  };
  // Beside the list there is room for one character only on wide screens; elsewhere it opens on its own
  const show = (slug: string) => {
    setSelected(slug);
    if (!window.matchMedia('(min-width: 64rem)').matches) setOpened(true);
  };
  const play = detail && (
    <a className="realm-btn realm-btn--primary" href={premadeWizardPath(detail.premade.slug, campaign?.publicId ?? null)}>
      {formatMessage(t.useLabel, { name: detail.name })}
    </a>
  );
  const story = detail && (
    <section className="space-y-3">
      <h3 className="font-serif text-2xl leading-tight font-medium text-heading">{t.storyHeading}</h3>
      <dl className="space-y-3 text-sm">
        {STORY_FIELDS.filter((field) => detail.premade.story[field]).map((field) => (
          <div key={field}>
            <dt className="font-semibold text-fg">{fields[field]}</dt>
            <dd className="font-serif text-lg leading-snug text-fg">{localize(detail.premade.story[field]!, lang)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div className="realm-on-picture">
          <h1 className="font-serif text-4xl leading-tight font-medium text-heading sm:text-5xl">{t.title}</h1>
          <p className="max-w-2xl text-sm text-fg">{t.text}</p>
          {campaign && <p className="mt-1 text-sm text-fg">{formatMessage(t.campaignText, { campaign: campaign.title })}</p>}
        </div>
        <a href={createOwn} className="realm-btn realm-btn--secondary realm-btn--sm">
          <Icon name="pencil" />
          {t.createOwn}
        </a>
      </header>

      {!detail ? (
        <p className="text-sm text-fg-secondary">{t.empty}</p>
      ) : (
        <div className="realm-premade">
          <ul className="realm-surface realm-list-rule realm-premade__list">
            {entries.map((entry) => {
              const current = entry === detail;
              return (
                <li key={entry.premade.slug}>
                  <button type="button" className="realm-premade__entry" aria-current={current || undefined} onClick={() => show(entry.premade.slug)}>
                    {picture(entry.premade.slug)}
                    <span className="min-w-0 flex-1">
                      <span className="block font-serif text-xl leading-tight font-semibold">{entry.name}</span>
                      <span className={current ? 'realm-premade__line realm-chosen' : 'realm-premade__line'}>{lineOf(entry)}</span>
                      <span className="realm-premade__summary">{localize(entry.premade.summary, lang)}</span>
                    </span>
                    <Icon name="chevron-right" className="realm-premade__open" />
                  </button>
                </li>
              );
            })}
          </ul>

          <section className="realm-premade__detail" aria-label={detail.name}>
            <div>
              <h2 className="font-serif text-3xl leading-tight font-medium text-heading">{detail.name}</h2>
              <p className="text-sm text-fg">{levelLine(detail)}</p>
            </div>
            <p className="text-sm text-fg">{localize(detail.premade.summary, lang)}</p>
            <AbilityGrid sheet={detail.sheet} labels={labels} />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              {play}
              <button type="button" className="realm-btn realm-btn--secondary" onClick={() => setOpened(true)}>
                {t.allValues}
              </button>
            </div>
            {story}
          </section>
        </div>
      )}

      {detail && (
        <DetailDrawer open={opened} title={detail.name} subtitle={levelLine(detail)} picture={picture(detail.premade.slug) || undefined} onClose={() => setOpened(false)} closeLabel={dictionary.ui.close} footer={play}>
          <div className="space-y-8">
            <p className="text-sm text-fg">{localize(detail.premade.summary, lang)}</p>
            <CharacterSheetView sheet={detail.sheet} content={content} labels={labels} dictionary={dictionary} />
            {story}
          </div>
        </DetailDrawer>
      )}
    </div>
  );
}

export default withRules(PremadeGallery);
