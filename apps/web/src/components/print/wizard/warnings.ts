/** The reader's and the fit's warnings in the language of the app; unknown ones stay as they are. */
import { useI18n } from 'vue-i18n'
import { warningKey } from '../reading.ts'

export function useWarnings(): (list: string[]) => string[] {
  const { t } = useI18n()
  return (list) => list.map((warning) => {
    const key = warningKey(warning)
    return key ? t(`paper-station.wizard.warning.${key}`) : warning
  })
}
