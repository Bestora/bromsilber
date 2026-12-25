/** Shared types of the graphs. Data always comes in physical units; the graphs do the drawing. */

/** [x, y] pairs, strictly increasing in x (same shape as the engine's `Points`). */
export type XyPoints = [number, number][]

/** Named light and dye colours (`graphs.css`); any other string is used as a CSS colour, e.g. a dye colour computed from its spectrum. */
export type LayerColor = 'ink' | 'red' | 'green' | 'blue' | 'cyan' | 'magenta' | 'yellow' | (string & {})

export interface CurveSeries {
  id: string
  /** Written at the end of the line, so keep it short: "Red", "Grade 2". */
  label: string
  /** [log10 exposure in lux·s, density] */
  points: XyPoints
  color?: LayerColor
}

export interface SpectrumSeries {
  id: string
  label: string
  /** [nm, value]: log10 sensitivity or density, depending on the graph's `unit`. */
  points: XyPoints
  color?: LayerColor
}

/** One read-out entry, "label value", optionally with the line's colour next to it. */
export interface ReadoutItem {
  label: string
  value: string
  color?: LayerColor
  /** Position in the drawing order: picks the dash pattern when colour cannot tell lines apart (safelight). */
  index?: number
}

/** A point of the plot that can be dragged or moved with the arrow keys. Position in CSS px inside the plot. */
export interface PlotHandle {
  id: string
  x: number
  y: number
  /** Name for screen readers, e.g. "Point 2". */
  label: string
  /** Current value with units, e.g. "−1.20 log lux·s, density 0.82". */
  valueText: string
  min: number
  max: number
  now: number
  /** Arrow keys that move it; drawn as a hint in the handle's shape. */
  axis: 'x' | 'y' | 'xy'
}
