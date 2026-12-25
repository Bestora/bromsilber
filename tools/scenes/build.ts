/**
 * Builds the sample scenes in apps/web/public/scenes.
 *
 *   node tools/scenes/build.ts <download-dir> [--previews <dir>] [--only night,portrait]
 *
 * The panoramas (about 100 MB each) are downloaded into <download-dir> once and are not part of the repository.
 * Building the still life takes several minutes.
 */
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { colorChart, CHART_KELVIN, greyWedge } from './chart.ts'
import { encodeScene, toRec2020, toRec709 } from './encode.ts'
import { LARGE_SCENES, type SceneId } from './load.ts'
import { logAverage, toneMap, writePng } from './preview.ts'
import { renderView, type View } from './project.ts'
import { readRadiance, type LinearImage } from './radiance.ts'
import { renderStillLife, STILL_LIFE_KELVIN } from './stillLife.ts'

/** A photograph taken inside a Poly Haven panorama (CC0). */
export interface Photograph {
  /** Id on polyhaven.com. */
  asset: string
  view: View
  /** Geometric mean of the picture after metering: how bright the photographer wants the scene as a whole. */
  key: number
  /** White balance the panorama was developed with: from the Poly Haven record, else estimated (see the README). */
  kelvin: number
}

export const PHOTOGRAPHS: Partial<Record<SceneId, Photograph>> = {
  night: { asset: 'hansaplatz', view: { yaw: 90, pitch: 0, focalMm: 40, shiftMm: 5 }, key: 0.042, kelvin: 3600 },
  landscape: { asset: 'symmetrical_garden_02', view: { yaw: -170, pitch: 0, focalMm: 30, shiftMm: 2.5 }, key: 0.165, kelvin: 5539 },
  interior: { asset: 'artist_workshop', view: { yaw: 88, pitch: -4, focalMm: 26 }, key: 0.11, kelvin: 5503 },
}

export const SIZE = { width: 768, height: 512 }

async function panorama(dir: string, asset: string): Promise<LinearImage> {
  const file = path.join(dir, `${asset}_8k.hdr`)
  if (!existsSync(file)) {
    const url = `https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/8k/${asset}_8k.hdr`
    console.log('downloading', url)
    const response = await fetch(url, { headers: { 'user-agent': 'scene-builder/1.0' } })
    if (!response.ok || !response.body) throw new Error(`${url}: ${response.status}`)
    await pipeline(Readable.fromWeb(response.body as never), createWriteStream(`${file}.part`))
    renameSync(`${file}.part`, file)
  }
  return readRadiance(readFileSync(file))
}

async function main() {
  const [dir, ...rest] = process.argv.slice(2)
  if (!dir) throw new Error('usage: node tools/scenes/build.ts <download-dir> [--previews <dir>] [--only id,id]')
  const option = (name: string) => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : undefined)
  const previews = option('--previews')
  const only = option('--only')?.split(',')
  const wanted = (id: SceneId) => !only || only.includes(id)
  const out = new URL('../../apps/web/public/scenes/', import.meta.url)
  mkdirSync(dir, { recursive: true })
  mkdirSync(out, { recursive: true })
  if (previews) mkdirSync(previews, { recursive: true })

  const write = (name: string, image: LinearImage, whiteKelvin: number, focalLengthMm?: number) => {
    const bytes = encodeScene({ image, whiteKelvin, focalLengthMm })
    writeFileSync(new URL(`${name}.bin`, out), bytes)
    if (previews) writePng(path.join(previews, `${name}.png`), image.width, image.height, toneMap(toRec709(image), 1))
    let max = 0, sum = 0
    for (const v of image.data) { if (v > max) max = v }
    for (let i = 1; i < image.data.length; i += 3) sum += Math.log2(Math.max(1e-6, image.data[i]!))
    console.log(`${name}.bin ${image.width}×${image.height} ${(bytes.length / 1e6).toFixed(2)} MB, brightest ${Math.log2(max / 0.18).toFixed(1)} stops above grey, average ${(sum / (image.data.length / 3) - Math.log2(0.18)).toFixed(1)}`)
  }

  for (const [id, shot] of Object.entries(PHOTOGRAPHS) as [SceneId, Photograph][]) {
    if (!wanted(id)) continue
    const source = await panorama(dir, shot.asset)
    const sizes = [{ suffix: '', ...SIZE }, ...(LARGE_SCENES.includes(id) ? [{ suffix: '-large', width: SIZE.width * 2, height: SIZE.height * 2 }] : [])]
    let gain: number | undefined
    for (const { suffix, width, height } of sizes) {
      const image = toRec2020(renderView(source, shot.view, width, height))
      // Both sizes get the exposure metered on the small one.
      gain ??= shot.key / logAverage(image)
      for (let i = 0; i < image.data.length; i++) image.data[i]! *= gain
      write(id + suffix, image, shot.kelvin, shot.view.focalMm)
    }
  }

  if (wanted('portrait')) {
    const image = await renderStillLife(SIZE.width, SIZE.height, 196)
    // Metered like a grey card on the set: the paper backdrop fills most of the frame, so the median is mid grey.
    const green = Float32Array.from({ length: image.width * image.height }, (_, i) => image.data[i * 3 + 1]!).sort()
    const gain = 0.18 / green[green.length >> 1]!
    for (let i = 0; i < image.data.length; i++) image.data[i]! *= gain
    write('portrait', image, STILL_LIFE_KELVIN, 70)
  }
  if (wanted('chart')) write('chart', colorChart(), CHART_KELVIN)
  if (wanted('wedge')) write('wedge', greyWedge(), CHART_KELVIN)
}

await main()
