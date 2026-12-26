/** Draws Instagram pictures from finished parts: `await window.share({ format, look, watermark, final, negative, crystals, … })`. */
import '@/styles/index.css'
import { film } from '@bromsilber/engine'
import { baseColour } from '@/components/film/box.ts'
import { drawShare, type ShareText } from '@/components/share/draw.ts'
import { planShare, type ShareFormat, type ShareLook } from '@/components/share/layout.ts'

interface Job { format: ShareFormat; look: ShareLook; watermark: boolean; final: string; negative: string; crystals: string; filmId: string; text: ShareText; crop?: [number, number, number, number] }

async function load(url: string, crop?: Job['crop']): Promise<ImageBitmap> {
  const whole = await createImageBitmap(await (await fetch(url)).blob())
  return crop ? createImageBitmap(whole, ...crop) : whole
}

Object.assign(window, {
  async share(job: Job) {
    await Promise.all(['600', '700', '800'].map(weight => document.fonts.load(`${weight} 40px "Archivo Variable"`)))
    const [final, negative, crystals] = await Promise.all([load(job.final, job.crop), load(job.negative, job.crop), load(job.crystals)])
    const stock = film(job.filmId)
    const plan = planShare(job.format, job.look, final.width / final.height, job.watermark)
    const canvas = Object.assign(document.createElement('canvas'), { width: plan.width, height: plan.height })
    drawShare(canvas.getContext('2d')!, plan, { final, negative, crystals }, job.text, { base: baseColour(stock), monochrome: stock.kind.startsWith('bw'), watermark: job.watermark })
    document.body.replaceChildren(canvas)
    return canvas.toDataURL('image/jpeg', 0.94)
  },
})
document.title = 'ready'
