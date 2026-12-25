/** What layers, dyes and crystals are called on screen. */
import type { Emulsion } from '@bromsilber/engine/types/film'
import { DYES, matchDye, sensitivityWord } from './spectra.ts'

type Translate = (key: string, named?: Record<string, unknown>) => string

/** Labels the lab and the templates write into films; these are translated, anything else is the user's own name. */
export const DEFAULT_LABELS = ['Blue-sensitive', 'Green-sensitive', 'Red-sensitive', 'Panchromatic', 'Green- and blue-sensitive', 'New layer']

export const layerName = (e: Emulsion, t: Translate): string =>
  e.label && !DEFAULT_LABELS.includes(e.label) ? e.label : t(`lab.sees.${sensitivityWord(e.sensitivity)}`)

/** The dye of a layer as a short phrase: "yellow dye", "silver", or the dye's own name. */
export function dyeName(id: string, t: Translate): string {
  const dye = DYES.find(d => d.id === id)
  if (!dye) return t('lab.dye.own')
  if (dye.family === 'measured') {
    const [stock, colour] = id.split('-')
    return t('lab.dye.measured', { colour: t(`lab.colour.${colour}`), stock: t(`lab.stock.${stock}`) })
  }
  return t(`lab.dye.${id}`)
}

export function makesPhrase(e: Emulsion, t: Translate): string {
  if (e.image.type === 'silver') return t('lab.makes.silver')
  const id = matchDye(e.image.density)
  if (!id) return t('lab.makes.own')
  const measured = DYES.find(d => d.id === id)?.family === 'measured'
  return t('lab.makes.dye', { colour: measured ? t(`lab.colour.${id.split('-')[1]}`) : t(`lab.dye.${id}`) })
}
