/** Stops in running text and on controls: "+⅔ stop", "1⅓ Blenden". */
import { formatStops } from '../../../i18n.ts'

/** The nearest third or half stop, the fractions photographers speak in. */
export function spokenStops(stops: number): number {
  const third = Math.round(stops * 3) / 3
  const half = Math.round(stops * 2) / 2
  return Math.abs(half - stops) < Math.abs(third - stops) ? half : third
}

/** The amount without its sign, for sentences like "… stops more light". */
export const stopsAmount = (stops: number): string => formatStops(Math.abs(spokenStops(stops))).replace(/^[+−]/, '')

/** Which of "stop | stops" goes with an amount: up to one whole stop is singular, nothing at all is plural. */
export const stopsPlural = (stops: number): number => (Math.abs(stops) > 0.01 && Math.abs(stops) <= 1.01 ? 1 : 2)

/** Exposure values live on a grid of sixth stops, like the metering proposal. */
export const toSixth = (stops: number): number => Math.round(stops * 6) / 6
