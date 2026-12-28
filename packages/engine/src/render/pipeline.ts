/**
 * The stages in the order light and film take them. Every method records, submits and returns new fields; the caller releases
 * them. Command buffers are kept to one step each so that a weak GPU never runs one for long.
 */
import type { ExposeParams, Region } from '../contracts.ts'
import type { Field, Gpu } from '../gpu/gpu.ts'
import { halationKernel } from '../optics/halation.ts'
import { BathStage } from '../stages/bath.ts'
import { BlurStage } from '../stages/blur.ts'
import type { CrystalMode } from '../stages/crystals.ts'
import { CrystalStage } from '../stages/crystals.ts'
import { DevelopStage } from '../stages/develop.ts'
import { DirectStage } from '../stages/direct.ts'
import { EncodeStage } from '../stages/encode.ts'
import { EnlargeStage } from '../stages/enlarge.ts'
import { ExposeStage } from '../stages/expose.ts'
import { HalationStage } from '../stages/halation.ts'
import { MicroscopeStage } from '../stages/microscope.ts'
import { ScanStage } from '../stages/scan.ts'
import type { Vec4 } from '../types/common.ts'
import type { Plan } from './plan.ts'

/** Fields that are kept between renders, each valid as long as its key is the same. */
export class Slots {
  private gpu: Gpu
  private slots = new Map<string, { key: string; field: Field }>()

  constructor(gpu: Gpu) {
    this.gpu = gpu
  }

  get(name: string, key: string, make: () => Field): Field {
    const slot = this.slots.get(name)
    if (slot?.key === key) return slot.field
    this.drop(name)
    const field = make()
    this.slots.set(name, { key, field })
    return field
  }

  find(name: string, key: string): Field | undefined {
    const slot = this.slots.get(name)
    return slot?.key === key ? slot.field : undefined
  }

  drop(name: string): void {
    this.gpu.release(this.slots.get(name)?.field)
    this.slots.delete(name)
  }

  clear(): void {
    for (const name of [...this.slots.keys()]) this.drop(name)
  }
}

/** What is computed from the whole frame at low resolution and read by every part of it. */
export interface Coarse {
  region: Region
  /** Light that comes back from the base; absent for a film without halation. */
  spread: Field | undefined
  /** Effective development time per lane. */
  bath: Field
}

export class Pipeline {
  readonly gpu: Gpu
  private expose: ExposeStage
  private blur: BlurStage
  private halation: HalationStage
  private bath: BathStage
  private develop: DevelopStage
  private crystals: CrystalStage
  private scan: ScanStage
  private enlarge: EnlargeStage
  private direct: DirectStage
  readonly microscope: MicroscopeStage
  readonly encode: EncodeStage

  constructor(gpu: Gpu) {
    this.gpu = gpu
    this.expose = new ExposeStage(gpu)
    this.blur = new BlurStage(gpu)
    this.halation = new HalationStage(gpu)
    this.bath = new BathStage(gpu)
    this.develop = new DevelopStage(gpu)
    this.crystals = new CrystalStage(gpu)
    this.scan = new ScanStage(gpu)
    this.enlarge = new EnlargeStage(gpu)
    this.direct = new DirectStage(gpu)
    this.microscope = new MicroscopeStage(gpu)
    this.encode = new EncodeStage(gpu)
  }

  submit<T>(record: (enc: GPUCommandEncoder) => T): T {
    const enc = this.gpu.encoder()
    const result = record(enc)
    this.gpu.submit(enc)
    return result
  }

  /**
   * Exposure of the whole frame (`rgb` covering `region`), the halation spread from it and the developer bath. `key` identifies the
   * exposure; only what depends on something that changed is computed again.
   */
  coarse(slots: Slots, key: string, rgb: () => Field, region: Region, plan: Plan, params: ExposeParams): Coarse {
    const { film } = plan
    const { base, halation } = film.stock
    const exposure = () => slots.get('exposure', key, () => this.submit(enc => this.expose.encode(enc, rgb(), region, params)))
    const spread = halation.gain.some(g => g > 0)
      ? slots.get('spread', key + JSON.stringify([base, halation.transmittance]), () => {
          const light = exposure()
          return this.submit(enc => this.halation.spread(enc, light, region, halationKernel(base, halation)))
        })
      : undefined
    const bath = slots.get('bath', key + plan.filmKey, () => {
      const light = exposure()
      return this.submit(enc => {
        const total = spread ? this.halation.merge(enc, light, region, spread, region, halation.gain) : undefined
        const tau = this.bath.encode(enc, total ?? light, region, film)
        this.gpu.release(total)
        return tau
      })
    })
    return { region, spread, bath }
  }

  /** Light that reaches the crystals: exposure, scatter in the emulsion and halation, in lux·s per lane. */
  light(rgb: Field, region: Region, plan: Plan, params: ExposeParams, coarse: Coarse): Field {
    const { scatter, stock } = plan.film
    const pitch = region.scale * region.umPerPixel
    const px = (um: Vec4) => um.map(v => v / pitch) as Vec4
    return this.submit(enc => {
      const direct = this.expose.encode(enc, rgb, region, params)
      const scattered = this.blur.encodeDouble(enc, direct, px(scatter.coreUm), px(scatter.wideUm), scatter.wideWeight)
      this.gpu.release(direct)
      if (!coarse.spread) return scattered
      const total = this.halation.merge(enc, scattered, region, coarse.spread, coarse.region, stock.halation.gain)
      this.gpu.release(scattered)
      return total
    })
  }

  /** The part of `light` that halation added: what `merge` makes of no direct light at all. */
  halo(width: number, height: number, region: Region, plan: Plan, coarse: Coarse): Field {
    return this.submit(enc => {
      const dark = this.gpu.field(width, height)
      enc.clearBuffer(dark.buffer)
      if (!coarse.spread) return dark
      const halo = this.halation.merge(enc, dark, region, coarse.spread, coarse.region, plan.film.stock.halation.gain)
      this.gpu.release(dark)
      return halo
    })
  }

  developed(light: Field, region: Region, plan: Plan, coarse: Coarse): Field {
    return this.submit(enc => this.develop.encode(enc, light, region, coarse.bath, coarse.region, plan.film))
  }

  /** The negative (or slide): amount of dye or silver per lane after the dye clouds have spread around their crystals. */
  negative(rgb: Field, region: Region, plan: Plan, params: ExposeParams, coarse: Coarse, mode: CrystalMode): Field {
    const light = this.light(rgb, region, plan, params, coarse)
    const developed = this.developed(light, region, plan, coarse)
    const spotUm = plan.output.mode === 'scan' ? plan.output.program.blurUm : 0
    let enc = this.gpu.encoder()
    const next = () => {
      this.gpu.submit(enc)
      return (enc = this.gpu.encoder())
    }
    const amount = this.crystals.encode(enc, light, developed, region, plan.film, { seed: plan.setup.recipe.seed, mode, spotUm, next })
    this.gpu.submit(enc)
    this.gpu.release(light, developed)
    const pitch = region.scale * region.umPerPixel
    const clouds = this.submit(enc => this.blur.encode(enc, amount, plan.film.cloudUm.map(um => um / pitch) as Vec4))
    this.gpu.release(amount)
    return clouds
  }

  /** Negative → XYZ of the finished picture: scanned (with the scanner's optics), printed or looked at directly. */
  output(amount: Field, region: Region, plan: Plan): Field {
    const { output, film } = plan
    return this.submit(enc => {
      if (output.mode === 'print') return this.enlarge.encode(enc, amount, region, output.program)
      if (output.mode === 'direct') return this.direct.encode(enc, amount, film, output)
      const sigma = output.program.blurUm / (region.scale * region.umPerPixel)
      const seen = this.blur.encode(enc, amount, [sigma, sigma, sigma, sigma])
      const xyz = this.scan.encode(enc, seen, output.program)
      this.gpu.release(seen)
      return xyz
    })
  }

  /** The film itself on a light table. */
  lightbox(amount: Field, plan: Plan): Field {
    return this.submit(enc => this.direct.encode(enc, amount, plan.film, { view: 'lightbox', brightness: 0 }))
  }
}
