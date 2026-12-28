/** What the four steps of the calibration share: the paper, what has been read so far, and what can be done with it. */
import { computed, reactive, ref, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Sample } from '@bromsilber/printing/calibration/model'
import { printPicture } from '../../../platform/print.ts'
import { whileAwake } from '../../../platform/wake-lock.ts'
import type { Detection } from '../jobs.ts'
import { useLabels } from '../labels.ts'
import type { StoredCalibration } from '../library.ts'
import { download } from '../platform.ts'
import { addCalibration, medium, printer } from '../station.ts'
import { run, type JobError } from '../worker.ts'

export const STEPS = ['chart', 'load', 'check', 'save'] as const
export type Step = (typeof STEPS)[number]
export type Method = 'scanner' | 'camera'
export type Fitted = Pick<StoredCalibration, 'calibration' | 'samples' | 'proof'>

export function useCalibration() {
  const { t, locale } = useI18n()
  const labels = useLabels()

  // The paper is fixed for the whole wizard: a chart only reads back on the paper it was made for.
  const paper = medium.value
  const machine = printer.value
  /** The flatbed of the ET-8550 and most others ends at A4. */
  const tooBigToScan = Math.min(paper.widthMm, paper.heightMm) > 216 || Math.max(paper.widthMm, paper.heightMm) > 297

  const step = ref<Step>('chart')
  const busy = ref('')
  const error = ref('')

  const pages = ref(Math.min(paper.widthMm, paper.heightMm) < 90 ? 2 : 1)
  /** No chart fits on this paper. */
  const tooSmall = ref(false)

  const method = ref<Method>(machine.id === 'epson-et-8550' && !tooBigToScan ? 'scanner' : 'camera')
  /** One reading per chart page that has been loaded. */
  const readings = shallowRef<Detection[]>([])
  const shown = shallowRef<Detection>()
  const nextPage = computed(() => Array.from({ length: pages.value }, (_, i) => i).find((i) => !readings.value.some((r) => r.reading.page === i)))

  const result = shallowRef<Fitted>()
  const name = ref('')

  function go(to: Step) {
    step.value = to
    error.value = ''
  }

  /** A job of some seconds: `label` says what happens, and the screen stays on until it is done. */
  async function working(label: string, job: () => Promise<void>, failed: (problem: Error) => string) {
    busy.value = label
    error.value = ''
    try {
      await whileAwake(job)
    } catch (problem) {
      error.value = failed(problem as Error)
    } finally {
      busy.value = ''
    }
  }

  const chartOutput = (how: 'print' | 'pdf' | 'png', index = 0) => working(t('paper-station.output.making'), async () => {
    const { files } = await run('chart', { media: paper, pages: pages.value, format: how === 'pdf' ? 'pdf' : 'png' })
    const stem = `bromsilber chart ${machine.id} ${paper.id}`
    if (how === 'print') await printPicture(files[index]!, paper)
    else if (how === 'pdf') download(files[0]!, `${stem}.pdf`)
    else files.forEach((f, i) => download(f, `${stem} ${i + 1}.png`))
  }, () => t(how === 'print' ? 'paper-station.output.printFailed' : 'paper-station.wizard.chartFailed'))

  async function read(picked: File | undefined) {
    if (!picked || busy.value) return
    await working(t('paper-station.wizard.reading'), async () => {
      const found = await run('detect', { file: picked, fileName: picked.name, media: paper, pages: pages.value })
      // The reader may have found that another number of pages was printed than is chosen here.
      pages.value = found.chart.pages.length
      readings.value = [...readings.value.filter((r) => r.reading.page !== found.reading.page && r.chart.pages.length === pages.value), found]
      shown.value = found
      step.value = 'check'
    }, (problem) => {
      const { problem: reason, code, message } = problem as JobError
      return reason ? t(`paper-station.wizard.problem.${reason}`)
        : code === 'unreadable' ? t('paper-station.wizard.unreadable', { name: picked.name })
        : t('paper-station.wizard.failed', { reason: message })
    })
  }

  async function fit() {
    step.value = 'save'
    result.value = undefined
    await working(t('paper-station.wizard.fitting'), async () => {
      const samples: Sample[] = readings.value.flatMap(({ chart, reading }) =>
        chart.pages[reading.page]!.patches.map((patch, i) => ({
          rgb: patch.rgb.map((v) => v / 255) as Sample['rgb'],
          xyz: reading.xyz[i]!,
        })))
      const fitted = await run('fit', { samples, info: { printer: machine.id, medium: paper.id, method: method.value } })
      result.value = { ...fitted, samples }
      // Short, so that it reads in a narrow list: model, paper size, day.
      const model = machine.name.replace(/\s*\(.*\)$/, '').replace(/^(Canon|Epson EcoTank|Xiaomi( Mijia)?|Mijia|Mi) /, '')
      const day = new Intl.DateTimeFormat(locale.value, { day: 'numeric', month: 'short' }).format(new Date())
      name.value = `${model}, ${labels.medium(paper).split(', ')[0]}, ${day}`
    }, (problem) => t('paper-station.wizard.failed', { reason: problem.message }))
  }

  /** True when the calibration is stored and the wizard can go. */
  async function keep(): Promise<boolean> {
    const done = result.value
    if (!done || !name.value.trim()) return false
    await addCalibration({ id: crypto.randomUUID(), name: name.value.trim(), addedAt: Date.now(), ...done })
    return true
  }

  return reactive({
    // In shallow refs, so that they stay the plain objects a worker can be sent.
    paper: shallowRef(paper), machine: shallowRef(machine),
    tooBigToScan,
    step, busy, error, pages, tooSmall, method, readings, shown, nextPage, result, name, go, chartOutput, read, fit, keep,
  })
}

export type Calibration = ReturnType<typeof useCalibration>
