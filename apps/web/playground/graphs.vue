<!-- Playground page of the graphs, mounted by graphs.ts. -->
<script setup lang="ts">
import { ref } from 'vue'
import { sampleBlackAndWhite, sampleNegative } from '@bromsilber/engine/testing/sample-films'
import type { FilmCurves } from '@bromsilber/engine/contracts'
import { CurveGraph, GrainGraph, HistogramGraph, SparkCurve, SpectrumGraph, type SpectrumSeries, type XyPoints } from '../src/components/graphs'
import { valueAt } from '../src/components/graphs/paths.ts'
import portra from '../../../data/datasheets/kodak-portra-400.json'
import velvia from '../../../data/datasheets/fuji-velvia-50.json'
import hp5 from '../../../data/datasheets/ilford-hp5-plus.json'

interface Sheet { iso: number | null; curves: Record<string, unknown>; spectralSensitivity?: Record<string, unknown>; dyeDensity?: Record<string, unknown> }

/** The measured curves in the shape the engine delivers them. */
function measured(sheet: Sheet, shift = 0): FilmCurves {
  const channels = ['red', 'green', 'blue', 'visual'].map(c => sheet.curves[c] as XyPoints | undefined).filter((c): c is XyPoints => !!c)
  const from = Math.max(...channels.map(c => c[0][0])), to = Math.min(...channels.map(c => c[c.length - 1][0]))
  const logH = Array.from({ length: 120 }, (_, i) => from + ((to - from) * i) / 119)
  const density = channels.map(c => logH.map(x => valueAt(c, x + shift)))
  const midLogH = Math.log10(8.125 / sheet.iso!)
  const gamma = density.map((_, i) => Math.abs(valueAt(channels[i], midLogH + 0.6) - valueAt(channels[i], midLogH - 0.6)) / 1.2)
  return { logH, density, midLogH, speedIso: sheet.iso!, gamma, rmsGranularity: 8, crystalsPerFrame: 1e10 }
}

const byWavelength = (sheet: Sheet, block: 'spectralSensitivity' | 'dyeDensity', key: string): XyPoints => sheet[block]![key] as XyPoints

/** A plausible picture: deep shadows, a broad middle, a bright sky that clips a little. */
function samplePicture() {
  const bins = new Array<number>(256).fill(0)
  const bump = (stops: number, width: number, weight: number) => {
    for (let i = 0; i < 256; i++) bins[i] += weight * Math.exp(-0.5 * (((i + 0.5) / 16 - 12 - stops) / width) ** 2)
  }
  bump(-6.3, 0.9, 500); bump(-3.2, 1.1, 900); bump(-1.6, 0.5, 700); bump(-0.35, 0.18, 1000)
  for (let i = 193; i < 256; i++) bins[i] = 0
  return { bins: bins.map(Math.round), clippedLow: 0.0012, clippedHigh: 0.018 }
}

const query = new URLSearchParams(location.search)
const only = query.get('only')
const column = query.get('w') ? `${query.get('w')}px` : ''
const show = (name: string) => !only || only.split(',').includes(name)

const colour = measured(portra as unknown as Sheet)
const slide = measured(velvia as unknown as Sheet)
const mono = measured(hp5 as unknown as Sheet)
const pushed = measured(portra as unknown as Sheet, 0.3)

const points = ref<XyPoints>([[-3.4, 0.2], [-2.7, 0.3], [-1.9, 0.72], [-0.7, 1.5], [0.4, 2.05]])
const commits = ref(0)

const sensitivity: SpectrumSeries[] = (['blue', 'green', 'red'] as const).map(c => ({
  id: c, label: { blue: 'Blue layer', green: 'Green layer', red: 'Red layer' }[c], color: c,
  points: byWavelength(portra as unknown as Sheet, 'spectralSensitivity', c),
}))
const dyes: SpectrumSeries[] = (['yellow', 'cyan'] as const).map(c => ({
  id: c, label: { yellow: 'Yellow', cyan: 'Cyan' }[c], color: c, points: byWavelength(velvia as unknown as Sheet, 'dyeDensity', c),
}))
const magenta = ref<XyPoints>(byWavelength(velvia as unknown as Sheet, 'dyeDensity', 'magenta'))
const pan = ref<XyPoints>(byWavelength(hp5 as unknown as Sheet, 'spectralSensitivity', 'pan'))

const histogram = samplePicture()
const cards = [
  { name: 'Portra 400', curves: colour }, { name: 'Velvia 50', curves: slide }, { name: 'HP5 Plus', curves: mono },
]
const layer = sampleNegative.emulsions[1].crystals
const silver = sampleBlackAndWhite.emulsions
</script>

<template>
  <main :style="column ? { '--column': column } : {}">
    <section v-if="show('curve')"><h3>Portra 400, compared with push 1</h3><CurveGraph :curves="colour" :compare="pushed" compare-label="Push 1 stop" /></section>
    <section v-if="show('curve')"><h3>Velvia 50 slide</h3><CurveGraph :curves="slide" /></section>
    <section v-if="show('curve')"><h3>HP5 Plus</h3><CurveGraph :curves="mono" /></section>
    <section v-if="show('lab')"><h3>Lab: control points ({{ commits }} commits)</h3>
      <CurveGraph v-model="points" :mid-log-h="-1.69" points-label="Draft" @commit="commits++" />
    </section>
    <section v-if="show('spectrum')"><h3>Portra 400 sensitivity</h3><SpectrumGraph unit="log" :series="sensitivity" /></section>
    <section v-if="show('spectrum')"><h3>Edit a layer's sensitivity, point by point</h3><SpectrumGraph unit="log" v-model="pan" edit="points" edit-label="Panchromatic" /></section>
    <section v-if="show('dye')"><h3>Velvia dyes, magenta editable</h3><SpectrumGraph v-model="magenta" :series="dyes" edit-label="Magenta" edit-color="magenta" /></section>
    <section v-if="show('histogram')"><h3>Histogram</h3><HistogramGraph :histogram="histogram" /></section>
    <section v-if="show('grain')"><h3>One layer</h3><GrainGraph :populations="layer" /></section>
    <section v-if="show('grain')"><h3>Silver film</h3><GrainGraph :emulsions="silver" /></section>
    <section v-if="show('spark')"><h3>On film cards</h3>
      <ul role="list"><li v-for="c in cards" :key="c.name"><SparkCurve :curves="c.curves" /><span>{{ c.name }}</span></li></ul>
    </section>
    <section v-if="show('empty')"><h3>Nothing yet</h3><CurveGraph /><HistogramGraph /><SpectrumGraph /><GrainGraph /></section>
  </main>
</template>
