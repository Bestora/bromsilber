/**
 * Descriptions and names that come from the data files, in the user's language. The files are written in English; the German
 * texts stand by id in `locales/de/data.json`. `locales/en/data.json` only holds the short lines shown for papers and
 * scanners in place of their datasheet text. What has no entry, such as someone's own film, keeps its own words.
 */
import { useI18n } from 'vue-i18n'

export type DescribedKind = 'films' | 'papers' | 'scanners' | 'developers'
/** `profiles`: the ICC profile links of a printer, which have no id of their own (see `profileId`). */
export type NamedKind = 'scanners' | 'developers' | 'filters' | 'profiles'

/** A key for a profile link, made from its English name without the bracketed note. */
export const profileId = (name: string): string =>
  name.split(' (')[0]!.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

export function useDataText() {
  const { t, te } = useI18n()
  const text = (key: string, own: string) => (te(key) ? t(key) : own)
  return {
    describe: (kind: DescribedKind, item: { id: string; description?: string }): string =>
      text(`data.about.${kind}.${item.id}`, item.description ?? ''),
    /** For names that are words ("Flatbed scanner"); product names have no entry and stay as they are. */
    name: (kind: NamedKind, item: { id: string; name: string }): string => text(`data.names.${kind}.${item.id}`, item.name),
  }
}
