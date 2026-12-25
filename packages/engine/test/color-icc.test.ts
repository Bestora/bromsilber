import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { iccProfile } from '../src/color/icc.ts'
import { D50_XYZ, decodeTransfer, encodeTransfer, SPACES } from '../src/color/spaces.ts'
import { apply3 } from '../src/math/linalg.ts'
import type { Vec3 } from '../src/types/common.ts'
import type { OutputSpace } from '../src/types/image.ts'

const names = Object.keys(SPACES) as OutputSpace[]

function parse(profile: Uint8Array) {
  const view = new DataView(profile.buffer)
  const text = (at: number) => String.fromCharCode(...profile.slice(at, at + 4))
  const tags = new Map<string, { offset: number; size: number }>()
  for (let i = 0; i < view.getUint32(128); i++) tags.set(text(132 + i * 12), { offset: view.getUint32(136 + i * 12), size: view.getUint32(140 + i * 12) })
  const fixed = (at: number) => view.getInt32(at) / 65536
  return { view, text, tags, fixed }
}

describe('ICC profiles', () => {
  it.each(names)('%s is a well formed v4 matrix profile', space => {
    const profile = iccProfile(space)
    const { view, text, tags, fixed } = parse(profile)
    expect(view.getUint32(0)).toBe(profile.length)
    expect(profile.length).toBeLessThan(1000)
    expect([view.getUint8(8), text(12), text(16), text(20), text(36)]).toEqual([4, 'mntr', 'RGB ', 'XYZ ', 'acsp'])
    expect([...tags.keys()]).toEqual(['desc', 'cprt', 'wtpt', 'chad', 'rXYZ', 'gXYZ', 'bXYZ', 'rTRC', 'gTRC', 'bTRC'])
    for (const { offset, size } of tags.values()) { expect(offset % 4).toBe(0); expect(offset + size).toBeLessThanOrEqual(profile.length) }
    const column = (tag: string) => [0, 1, 2].map(k => fixed(tags.get(tag)!.offset + 8 + 4 * k))
    if (space !== 'xyz-d50') {
      for (let k = 0; k < 3; k++) expect(column('rXYZ')[k] + column('gXYZ')[k] + column('bXYZ')[k]).toBeCloseTo(D50_XYZ[k], 4)
    }
  })

  const python = process.env.PY
  const hasLcms = !!python && spawnSync(python, ['-I', '-c', 'from PIL import ImageCms']).status === 0

  // LittleCMS (through Pillow) reads each profile and converts to its own sRGB; we must predict the same values.
  it.skipIf(!hasLcms)('LittleCMS converts from each profile as our matrices and curves do (needs PY with Pillow)', () => {
    // Greys and moderate colours: inside sRGB from every space, so nothing clips.
    const colours: Vec3[] = [[0, 0, 0], [255, 255, 255], [128, 128, 128], [40, 40, 40], [180, 120, 100], [90, 140, 110], [100, 110, 170], [200, 190, 120], [6, 4, 8]]
    const dir = mkdtempSync(join(tmpdir(), 'bromsilber-icc-'))
    try {
      for (const space of names.filter(n => n !== 'xyz-d50')) writeFileSync(join(dir, `${space}.icc`), iccProfile(space))
      const script = `
import json, sys
from PIL import Image, ImageCms
colours = json.loads(sys.argv[2])
image = Image.new('RGB', (len(colours), 1))
image.putdata([tuple(c) for c in colours])
out = {}
for name in json.loads(sys.argv[3]):
    profile = ImageCms.getOpenProfile(f'{sys.argv[1]}/{name}.icc')
    t = ImageCms.buildTransform(profile, ImageCms.createProfile('sRGB'), 'RGB', 'RGB',
        renderingIntent=ImageCms.Intent.RELATIVE_COLORIMETRIC, flags=ImageCms.Flags.NOOPTIMIZE)
    out[name] = [list(p) for p in ImageCms.applyTransform(image, t).getdata()]
print(json.dumps(out))
`
      const spaces = names.filter(n => n !== 'xyz-d50')
      const converted: Record<string, Vec3[]> = JSON.parse(execFileSync(python!, ['-I', '-W', 'ignore', '-c', script, dir, JSON.stringify(colours), JSON.stringify(spaces)]).toString())
      for (const space of spaces) {
        const { trc, toXyzD50 } = SPACES[space]
        colours.forEach((colour, i) => {
          const xyz = apply3(toXyzD50, colour.map(v => decodeTransfer(trc, v / 255)))
          const srgb = apply3(SPACES.srgb.fromXyzD50, xyz).map(v => 255 * encodeTransfer(SPACES.srgb.trc, Math.min(1, v)))
          for (let k = 0; k < 3; k++) {
            // In deep shadows of linear and gamma curves one 8-bit step of lcms's own rounding is a large part of the value.
            expect(Math.abs(converted[space][i][k] - srgb[k]), `${space} ${colour} channel ${k}: lcms ${converted[space][i]} ours ${srgb.map(Math.round)}`).toBeLessThanOrEqual(1.5)
          }
        })
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
