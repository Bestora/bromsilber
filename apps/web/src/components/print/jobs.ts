/** Everything the print station asks its worker to do, as plain async functions (tests call them directly). */
import type { PageLayout } from '@bromsilber/printing/layout'
import { openCms, type Cms } from '@bromsilber/printing/icc'
import { renderTestPage } from '@bromsilber/printing/testpage'
import type { Medium, PaperSize } from '@bromsilber/printing/printers'
import { makePdf, type PdfPage } from '@bromsilber/printing/pdf'
import { createChart, renderChartPage, type Chart, type ChartMedia } from '@bromsilber/printing/calibration/chart'
import { detectChart, type ChartReading } from '@bromsilber/printing/calibration/detect'
import type { ChartCapture } from '@bromsilber/printing/calibration/capture'
import { fitPrinter, type CalibrationInfo, type PrinterCalibration } from '@bromsilber/printing/calibration/fit'
import type { Sample } from '@bromsilber/printing/calibration/model'
import { writeJpeg } from '@bromsilber/engine/export/jpeg'
import { writePng } from '@bromsilber/engine/export/png'
import { writeTiff } from '@bromsilber/engine/export/tiff'
import type { OutputImage } from '@bromsilber/engine/types/image'
import { calibrationProof, composePreview, proof, renderPrintPage, type CalibrationProof, type Conversion, type PrintPage, type ProofSettings, type Proofed } from './pipeline.ts'

export type PrintFormat = 'jpeg' | 'png' | 'tiff' | 'pdf'

export interface PreviewJob {
  layout: PageLayout
  pictures: OutputImage[]
  longPx: number
  conversion: Conversion
  settings: ProofSettings
}

export interface FileJob {
  /** One per page. Only PDF holds more than one. */
  layouts: PageLayout[]
  pictures: OutputImage[]
  conversion: Conversion
  format: PrintFormat
  title: string
}

export interface ChartJob {
  media: ChartMedia & PaperSize
  pages: number
  /** `preview` renders only a small picture of the first page, which takes no time on any paper. */
  format: 'preview' | 'png' | 'pdf'
}

export interface TestPageJob {
  medium: Medium
  /** The printer, printed on the page. */
  name: string
  /** `preview` renders only a small picture for the screen. */
  format: 'preview' | 'png'
}

export interface DetectJob {
  file: Blob
  fileName: string
  media: ChartMedia
  pages: number
}

export interface Detection {
  reading: ChartReading
  chart: Chart
  /** The loaded picture, small, for showing what was found; `scale` maps capture pixels onto it. */
  preview: { width: number; height: number; data: Uint8ClampedArray; scale: number }
}

export interface Environment {
  wasmUrl?: string
  /** Decodes a picture file into pixels the chart reader understands. */
  decode(file: Blob, fileName: string): Promise<ChartCapture>
  encodeJpeg(image: OutputImage, quality: number): Promise<Uint8Array<ArrayBuffer>>
}

const JPEG_QUALITY = 0.95
const PREVIEW_PX = 1400
const CHART_PREVIEW_PX = 900
const TEST_PREVIEW_PX = 900

/**
 * 8 bit copy of a capture for the screen. Linear data gets sRGB's curve, each channel scaled to its own highest value:
 * that is the bare paper, so a RAW photo does not show the green cast of the sensor.
 */
function screenCopy(capture: ChartCapture, longPx: number): Detection['preview'] {
  const { width, height, channels, data, transfer } = capture
  const scale = Math.min(1, longPx / Math.max(width, height))
  const w = Math.max(1, Math.round(width * scale))
  const h = Math.max(1, Math.round(height * scale))
  const max = data instanceof Float32Array ? 1 : data instanceof Uint16Array ? 65535 : 255
  const peaks = [0, 0, 0]
  if (transfer === 'linear') {
    // Every 97th pixel is plenty to meet the paper.
    for (let i = 0; i < data.length; i += 97 * channels) for (let c = 0; c < 3; c++) peaks[c] = Math.max(peaks[c]!, data[i + c]!)
  }
  const show = transfer === 'linear'
    ? (v: number, c: number) => 255 * Math.min(1, v / (peaks[c] || 1)) ** (1 / 2.2)
    : (v: number) => (v / max) * 255
  const out = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    const sy = Math.min(height - 1, Math.floor((y + 0.5) / scale))
    for (let x = 0; x < w; x++) {
      const i = (sy * width + Math.min(width - 1, Math.floor((x + 0.5) / scale))) * channels
      const o = (y * w + x) * 4
      for (let c = 0; c < 3; c++) out[o + c] = show(data[i + c]!, c)
      out[o + 3] = 255
    }
  }
  return { width: w, height: h, data: out, scale }
}

export function createJobs(env: Environment) {
  let cms: Promise<Cms> | undefined
  const colour = () => (cms ??= openCms({ wasmUrl: env.wasmUrl }))

  async function encode(page: PrintPage, format: Exclude<PrintFormat, 'pdf'>, dpi: number): Promise<Blob> {
    const meta = { icc: page.icc, dpi }
    if (format === 'jpeg') return writeJpeg(await env.encodeJpeg(page.image, JPEG_QUALITY), meta)
    if (format === 'png') return writePng(page.image, meta)
    return writeTiff(page.image, { ...meta, deflate: true })
  }

  return {
    async preview(job: PreviewJob): Promise<Proofed> {
      const page = composePreview(job.layout, job.pictures, job.longPx)
      return proof(await colour(), page, job.pictures, job.conversion, job.settings)
    },

    async file(job: FileJob): Promise<Blob> {
      const engine = await colour()
      const first = job.layouts[0]
      if (!first) throw new Error('nothing to print')
      if (job.format !== 'pdf') {
        return encode(renderPrintPage(engine, first, job.pictures, job.conversion), job.format, first.medium.dpi)
      }
      const pages: PdfPage[] = []
      // Pages share one profile object, so the PDF stores it once.
      let shared: Uint8Array | undefined
      for (const layout of job.layouts) {
        const { image, icc } = renderPrintPage(engine, layout, job.pictures, job.conversion)
        const { widthMm, heightMm, printWidthMm, printHeightMm, printTopMm } = layout.medium
        pages.push({
          widthMm,
          heightMm,
          printWidthMm,
          printHeightMm,
          printTopMm,
          image: { width: image.width, height: image.height, channels: 3, data: image.data },
          icc: (shared ??= icc),
        })
      }
      const bytes = await makePdf(pages, { title: job.title })
      return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' })
    },

    async chart(job: ChartJob): Promise<{ files: Blob[]; preview: OutputImage; patches: number }> {
      const chart = createChart(job.media, { pages: job.pages })
      const patches = chart.pages.reduce((sum, p) => sum + p.patches.length, 0)
      const k = Math.min(1, CHART_PREVIEW_PX / Math.max(chart.pxWidth, chart.pxHeight))
      const preview = renderChartPage({ ...chart, pxWidth: Math.round(chart.pxWidth * k), pxHeight: Math.round(chart.pxHeight * k) }, 0)
      if (job.format === 'preview') return { files: [], preview, patches }
      const images = chart.pages.map((_, i) => renderChartPage(chart, i))
      if (job.format === 'png') {
        const files = await Promise.all(images.map((image) => writePng(image, { dpi: job.media.dpi })))
        return { files, preview, patches }
      }
      const { widthMm, heightMm, printWidthMm, printHeightMm, printTopMm } = job.media
      // Without a profile: the numbers must reach the printer exactly as they are.
      const bytes = await makePdf(images.map((image): PdfPage => ({
        widthMm,
        heightMm,
        printWidthMm,
        printHeightMm,
        printTopMm,
        image: { width: image.width, height: image.height, channels: 3, data: image.data },
        icc: null,
      })), { title: 'bromsilber calibration chart' })
      return { files: [new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' })], preview, patches }
    },

    async testPage({ medium, name, format }: TestPageJob): Promise<{ file?: Blob; preview?: OutputImage }> {
      if (format === 'png') return { file: await writePng(renderTestPage(medium, name), { dpi: medium.dpi }) }
      const longMm = Math.max(medium.printWidthMm, medium.printHeightMm)
      return { preview: renderTestPage(medium, name, Math.min(medium.dpi, (TEST_PREVIEW_PX / longMm) * 25.4)) }
    },

    async detect(job: DetectJob): Promise<Detection> {
      const capture = await env.decode(job.file, job.fileName)
      // Prints dry for an hour and the wizard forgets how many pages were chosen: the picture itself tells.
      let failure: unknown
      for (const pages of new Set([job.pages, 1, 2])) {
        try {
          const chart = createChart(job.media, { pages })
          return { reading: detectChart(capture, chart), chart, preview: screenCopy(capture, PREVIEW_PX) }
        } catch (error) {
          failure ??= error
          // Anything else (glare, blur …) is about the picture and would be the same for every chart.
          const problem = (error as { problem?: string }).problem
          if (problem !== 'mismatch' && problem !== 'not-found') throw error
        }
      }
      throw failure
    },

    async fit(job: { samples: Sample[]; info: CalibrationInfo }): Promise<{ calibration: PrinterCalibration; proof: CalibrationProof }> {
      return { calibration: fitPrinter(job.samples, job.info), proof: calibrationProof(job.samples) }
    },
  }
}

export type Jobs = ReturnType<typeof createJobs>
