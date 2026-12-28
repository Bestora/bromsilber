/** Draws Instagram pictures from finished parts: `await window.share({ format, look, watermark, photo, filmId, text })`. */
import '@/styles/index.css'
import { film } from '@bromsilber/engine'
import { drawShare, GLOW_REACH, type ShareText } from '@/components/share/draw.ts'
import { planShare, type ShareFormat, type ShareLook } from '@/components/share/layout.ts'
import { glowOf, grain } from '@/components/share/textures.ts'

interface Job { format: ShareFormat; look: ShareLook; watermark: boolean; photo: string; filmId: string; glow?: boolean; text: ShareText; crop?: [number, number, number, number] }

Object.assign(window, {
  async share(job: Job) {
    await Promise.all(['500', '600', '800'].map(weight => document.fonts.load(`${weight} 40px "Archivo Variable"`)))
    const whole = await createImageBitmap(await (await fetch(job.photo)).blob())
    const photo = job.crop ? await createImageBitmap(whole, ...job.crop) : whole
    const plan = planShare(job.format, job.look, photo.width / photo.height, { title: job.text.title, watermark: job.watermark })
    const canvas = Object.assign(document.createElement('canvas'), { width: plan.width, height: plan.height })
    const glow = job.glow && plan.look === 'frame' ? glowOf(photo, (GLOW_REACH * plan.film!.scale) / Math.max(plan.image.width, plan.image.height)) : undefined
    const stock = film(job.filmId)
    const text = { edge: stock.packaging?.edgeText, dx: stock.packaging?.dx, ...job.text }
    drawShare(canvas.getContext('2d')!, plan, { photo, grain: grain(), glow }, text, stock.kind.startsWith('bw'))
    document.body.replaceChildren(canvas)
    return canvas.toDataURL('image/jpeg', 0.94)
  },
})
document.title = 'ready'
