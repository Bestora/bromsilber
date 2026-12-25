/**
 * The graphs. All draw in real pixels, fill the width of their parent (from 200 px; made for 300 px and up) and
 * describe themselves in text. Editable ones emit `update:modelValue` always, `preview` while dragging and
 * `commit` once at the end of a gesture.
 *
 *   <CurveGraph :curves="darkroom.curves" :compare="other" compare-label="Box speed" />
 *   <CurveGraph v-model="points" :series="series" :mid-log-h="mid" @commit="save" />
 *   <SpectrumGraph unit="log" :series="[{ id, label, points, color: 'red' }]" />
 *   <SpectrumGraph unit="log" v-model="emulsion.sensitivity" edit="shape" :edit-label="emulsion.label" />
 *   <HistogramGraph :histogram="darkroom.histogram" />
 *   <GrainGraph :populations="emulsion.crystals" />   or   <GrainGraph :emulsions="film.emulsions" />
 *   <SparkCurve :curves="curves" />
 */
export { default as CurveGraph } from './CurveGraph.vue'
export { default as SpectrumGraph } from './SpectrumGraph.vue'
export { default as HistogramGraph } from './HistogramGraph.vue'
export { default as GrainGraph } from './GrainGraph.vue'
export { default as SparkCurve } from './SparkCurve.vue'
export { seriesFromCurves } from './curve.ts'
export { shapeOf, transformCurve, wavelengthRgb } from './spectrum.ts'
export type { CurveSeries, LayerColor, SpectrumSeries, XyPoints } from './types.ts'
