/** Names for people, built from the printer data so that they can be translated. */
import { useI18n } from 'vue-i18n'
import type { Medium } from '@bromsilber/printing/printers'
import { formatNumber } from '../../i18n.ts'
import { paperName } from './options.ts'

export function useLabels() {
  const { t } = useI18n()
  return {
    medium(medium: Medium): string {
      const name = paperName(medium, (v) => formatNumber(v, 1))
      const parts = [
        name.size,
        name.extra ? t(`paper-station.paperKind.${name.extra}`) : undefined,
        t(`paper-station.surface.${name.surface}`),
        t(name.borderless ? 'paper-station.paperKind.borderless' : 'paper-station.paperKind.margin'),
      ]
      return parts.filter(Boolean).join(', ')
    },
  }
}
