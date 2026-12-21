/**
 * Arabic heading of a proposal section, from the section saved on the bid or, when none was saved,
 * from the standard section catalogues by its key. Shared by the server and the browser.
 */

import { cleanSectionTitle, gulfSectionByKey } from './gulf-tender/proposal-sections';
import { masterTitleAr } from './proposal-templates/master-library-ar';

const ARABIC_LETTER = /[\u0600-\u06FF]/;

export function arabicSectionTitle(section: { section_key: string; title: string; title_ar?: string | null }): string {
  const saved = (section.title_ar ?? '').trim();
  if (saved) return saved;
  const title = cleanSectionTitle(section.title);
  if (ARABIC_LETTER.test(title)) return title;
  return gulfSectionByKey(section.section_key)?.titleAr ?? masterTitleAr(section.section_key);
}

/** English heading: the saved title when it is not Arabic, or else the catalogue's English title. */
export function englishSectionTitle(section: { section_key: string; title: string }): string {
  const title = cleanSectionTitle(section.title);
  if (!ARABIC_LETTER.test(title)) return title;
  return gulfSectionByKey(section.section_key)?.titleEn ?? title;
}
