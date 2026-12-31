/**
 * Why something of the register was not saved, in words. Without its code the
 * page can save nothing until it is loaded again: the bar for outdated pages
 * offers that, and what was typed to copy.
 */
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/world';
import '../../i18n/parts/worldEdit';
import { ContentRequestError } from '../../lib/campaignContent/client';
import { CodeFileError } from '../../lib/ui/codeFile';
import { ChangedMeanwhileError } from '../../lib/world/formBase';
import { announceOutdated } from '../../lib/versions/outdated';

export function saveProblem(err: unknown, dictionary: TranslationDictionary, otherwise: string): string {
  if (err instanceof CodeFileError) {
    announceOutdated();
    return dictionary.worldEdit.reloadFirst;
  }
  if (err instanceof ChangedMeanwhileError) return dictionary.worldEdit.changedMeanwhile;
  if (!(err instanceof ContentRequestError)) return otherwise;
  return err.status === 403 ? dictionary.world.forbidden : err.status === 409 ? dictionary.worldEdit.changedMeanwhile : otherwise;
}
