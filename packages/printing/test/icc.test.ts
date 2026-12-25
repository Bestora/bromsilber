import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { builtInProfiles, openCms, type Cms, type IccProfile, type Intent } from '../src/icc.ts'
import { softProof } from '../src/softproof.ts'

// Ghostscript's profiles serve as test data only; nothing of them is part of the repository.
const SYSTEM = '/usr/share/color/icc/ghostscript'
const hasProfiles = existsSync(join(SYSTEM, 'default_cmyk.icc'))
const python = process.env.PY ?? 'python3'
const hasPillow = (() => {
  try {
    execFileSync(python, ['-c', 'from PIL import ImageCms'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
})()

let cms: Cms
const folder = mkdtempSync(join(tmpdir(), 'icc-test-'))
beforeAll(async () => { cms = await openCms() })
afterAll(() => {
  cms.dispose()
  rmSync(folder, { recursive: true, force: true })
})

const system = (name: string) => cms.readProfile(readFileSync(join(SYSTEM, name)))

/** Reproducible pseudo random bytes. */
function noise(length: number, seed = 1): Uint8ClampedArray {
  const data = new Uint8ClampedArray(length)
  for (let i = 0; i < length; i++) data[i] = (seed = (seed * 48271) % 2147483647) % 256
  return data
}

describe('readProfile', () => {
  it('describes the built-in matrix profiles', () => {
    const profile = cms.readProfile(builtInProfiles['display-p3'])
    expect(profile).toMatchObject({ description: 'Display P3', version: 4.3, deviceClass: 'display', colorSpace: 'RGB', channels: 3, canOutput: true })
    expect(profile.intents).toEqual(['relative', 'absolute'])
    expect(profile.whitePoint[0]).toBeCloseTo(0.9642, 3)
    expect(profile.mediaBlack[1]).toBeCloseTo(0, 5)
    expect(profile.bytes).toEqual(builtInProfiles['display-p3'])
  })

  it.skipIf(!hasProfiles)('describes CMYK and grey profiles of version 2 and 4', () => {
    const cmyk = system('default_cmyk.icc')
    expect(cmyk).toMatchObject({ version: 2.1, deviceClass: 'output', colorSpace: 'CMYK', channels: 4, canOutput: true })
    expect(cmyk.intents).toEqual(['perceptual', 'relative', 'saturation', 'absolute'])
    expect(cmyk.description).toBe('Artifex CMYK SWOP Profile')
    // Paper white and the blackest ink mixture of a web offset process.
    expect(cmyk.whitePoint[1]).toBeCloseTo(0.736, 2)
    expect(cmyk.mediaBlack[1]).toBeGreaterThan(0.01)
    expect(cmyk.mediaBlack[1]).toBeLessThan(0.05)
    expect(system('ps_cmyk.icc')).toMatchObject({ version: 4.2, colorSpace: 'CMYK', intents: ['perceptual'] })
    expect(system('default_gray.icc')).toMatchObject({ colorSpace: 'GRAY', channels: 1 })
  })

  it('rejects files that are no usable profile', () => {
    expect(() => cms.readProfile(new Uint8Array(500))).toThrow('Not an ICC profile')
    expect(() => cms.readProfile(builtInProfiles.srgb.subarray(0, 200))).toThrow('truncated')
    const link = builtInProfiles.srgb.slice()
    link.set([...'link'].map(c => c.charCodeAt(0)), 12)
    expect(() => cms.readProfile(link)).toThrow('not supported')
  })

  it('names a profile with a broken tag as damaged and keeps working', () => {
    const broken = builtInProfiles.srgb.slice()
    // The tag table starts at 132; destroy the offsets of all of its entries.
    for (let i = 0; i < 10; i++) broken.fill(255, 136 + 12 * i, 140 + 12 * i)
    expect(() => cms.readProfile(broken)).toThrow('damaged')
    expect(cms.readProfile(builtInProfiles.srgb).description).toContain('sRGB')
  })

  it('keeps its own copy of the file, also of a Node Buffer', () => {
    const file = Buffer.from(builtInProfiles.srgb)
    const profile = cms.readProfile(file)
    file.fill(0)
    expect(profile.bytes).toEqual(builtInProfiles.srgb)
  })
})

describe('transform', () => {
  const open = () => ({ srgb: cms.readProfile(builtInProfiles.srgb), adobe: cms.readProfile(builtInProfiles['adobe-rgb']) })

  it('converts known colours', () => {
    const { srgb, adobe } = open()
    const lab = cms.transform({ from: srgb, to: cms.lab }).apply(new Float32Array([1, 0, 0, 1, 1, 1]))
    // sRGB red and white in CIE L*a*b* under D50 (Bradford).
    ;[54.29, 80.81, 69.89, 100, 0, 0].forEach((v, i) => expect(lab[i]).toBeCloseTo(v, 1))
    // The familiar Adobe RGB coordinates of sRGB red.
    const red = cms.transform({ from: srgb, to: adobe }).apply(new Uint8ClampedArray([255, 0, 0]))
    expect(Array.from(red)).toEqual([219, 0, 0])
  })

  it('gives the same result across chunk boundaries', () => {
    const { srgb, adobe } = open()
    const transform = cms.transform({ from: srgb, to: adobe })
    const input = noise(150_000 * 3)
    const whole = transform.apply(input)
    for (const at of [0, 65535, 65536, 131072, 149_999]) {
      expect(Array.from(transform.apply(input.subarray(at * 3, at * 3 + 3)))).toEqual(Array.from(whole.subarray(at * 3, at * 3 + 3)))
    }
  })

  it('copies the alpha channel and changes depth', () => {
    const { srgb, adobe } = open()
    const transform = cms.transform({ from: srgb, to: adobe })
    const rgba = new Uint8ClampedArray([255, 0, 0, 7, 0, 255, 0, 200])
    const same = transform.apply(rgba, { alpha: true })
    expect([same[3], same[7]]).toEqual([7, 200])
    const wide = transform.apply(rgba, { alpha: true, bits: 16 })
    expect(wide).toBeInstanceOf(Uint16Array)
    expect([wide[3], wide[7]]).toEqual([7 * 257, 200 * 257])
    expect(Math.abs(wide[0] - same[0] * 257)).toBeLessThan(200)
    expect(() => transform.apply(new Uint8ClampedArray(7))).toThrow('whole number')
  })

  // Adobe RGB to sRGB written out from the published primaries; both have the D65 white.
  const toSrgb = [[1.3982832, -0.3982832, 0], [0, 1, 0], [0, -0.0429384, 1.0429384]]
  const expected = (rgb: number[]) => toSrgb.map(row => {
    const linear = row.reduce((sum, m, i) => sum + m * rgb[i] ** (563 / 256), 0)
    const clipped = Math.min(1, Math.max(0, linear))
    return clipped <= 0.0031308 ? 12.92 * clipped : 1.055 * clipped ** (1 / 2.4) - 0.055
  })

  // Little CMS' precalculated table is off by up to 18 levels of 8 bit here.
  it.each([[16, 16], [16, 8], [8, 16]] as const)('is exact between matrix profiles from %i to %i bit', (from, to) => {
    const { srgb, adobe } = open()
    const colours = 4000, full = from === 16 ? 65535 : 255, out = to === 16 ? 65535 : 255
    let seed = 9
    // A third dark, where the curves are steepest.
    const input = Array.from({ length: colours * 3 }, (_, i) => (seed = (seed * 48271) % 2147483647) % (i < colours ? full >> 4 : full + 1))
    const result = cms.transform({ from: adobe, to: srgb }).apply(from === 16 ? new Uint16Array(input) : new Uint8Array(input), { bits: to })
    let worst = 0
    for (let p = 0; p < colours; p++) {
      const want = expected([0, 1, 2].map(c => input[p * 3 + c] / full))
      for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(result[p * 3 + c] / out - want[c]) * 255)
    }
    // The rest is the rounding of the matrix inside the profiles.
    expect(worst).toBeLessThan(1.6)
  })

  it.skipIf(!hasProfiles)('is exact from grey to RGB and back', () => {
    const grey = system('ps_gray.icc'), { adobe } = open()
    const ramp = new Uint16Array(512).map((_, i) => i * 128)
    for (const [from, to, input] of [[grey, adobe, ramp], [adobe, grey, ramp.slice(0, 510)]] as const) {
      const transform = cms.transform({ from, to })
      const exact = transform.apply(Float32Array.from(input, v => v / 65535))
      for (const bits of [8, 16] as const) {
        const result = transform.apply(input, { bits }), full = bits === 16 ? 65535 : 255
        result.forEach((v, i) => expect(Math.abs(v / full - exact[i]) * 255).toBeLessThan(0.6))
      }
    }
  })

  it('takes NaN and infinity in float pixels for numbers', () => {
    const { srgb, adobe } = open()
    const out = cms.transform({ from: srgb, to: adobe }).apply(new Float32Array([NaN, NaN, NaN, Infinity, Infinity, Infinity, -Infinity, 0, 0]))
    ;[0, 0, 0, 1, 1, 1, 0, 0, 0].forEach((v, i) => expect(out[i]).toBeCloseTo(v, 3))
  })

  it('can be disposed twice and says so afterwards', async () => {
    const other = await openCms()
    other.dispose()
    other.dispose()
    expect(() => other.readProfile(builtInProfiles.srgb)).toThrow('disposed')
  })

  it.skipIf(!hasProfiles)('uses 0..1 for float ink values', () => {
    const cmyk = system('default_cmyk.icc')
    const { srgb } = open()
    const ink = cms.transform({ from: srgb, to: cmyk }).apply(new Float32Array([0, 0, 0, 1, 1, 1]))
    for (const v of ink) expect(v).toBeLessThanOrEqual(1.001)
    expect(ink[3]).toBeGreaterThan(0.7) // black needs black ink
    const back = cms.transform({ from: cmyk, to: srgb }).apply(ink)
    for (let i = 3; i < 6; i++) expect(back[i]).toBeGreaterThan(0.97)
  })

  it('refuses closed transforms and profiles', () => {
    const { srgb, adobe } = open()
    const transform = cms.transform({ from: srgb, to: adobe })
    transform.close()
    expect(() => transform.apply(new Uint8ClampedArray(3))).toThrow('closed')
    const later = cms.transform({ from: srgb, to: adobe })
    cms.closeProfile(adobe)
    expect(() => later.apply(new Uint8ClampedArray(3))).toThrow('closed')
    expect(() => cms.transform({ from: srgb, to: adobe })).toThrow('closed')
  })
})

/** The same conversion with Pillow, which wraps a native Little CMS. */
const PILLOW = `
import sys, json
from PIL import Image, ImageCms
# Pillow re-serialises the output profile to attach it to the result, which fails for some valid profiles.
ImageCms.core.profile_tobytes = lambda profile: b''
a = json.loads(sys.argv[1])
data = sys.stdin.buffer.read()
image = Image.frombytes(a['inMode'], (len(data) // len(a['inMode']), 1), data)
if a.get('proof'):
    t = ImageCms.buildProofTransform(a['from'], a['to'], a['proof'], a['inMode'], a['outMode'], a['intent'], a['proofIntent'], a['flags'])
else:
    t = ImageCms.buildTransform(a['from'], a['to'], a['inMode'], a['outMode'], a['intent'], a['flags'])
sys.stdout.buffer.write(ImageCms.applyTransform(image, t).tobytes())
`

describe.skipIf(!hasProfiles || !hasPillow)('against Pillow ImageCms', () => {
  const NUMBER: Record<Intent, number> = { perceptual: 0, relative: 1, saturation: 2, absolute: 3 }
  const MODE = { RGB: 'RGB', CMYK: 'CMYK', GRAY: 'L' } as Record<string, string>
  const PIXELS = 20_000

  const load = (name: 'srgb' | string) => {
    const bytes = name === 'srgb' ? builtInProfiles.srgb : new Uint8Array(readFileSync(join(SYSTEM, name)))
    const path = join(folder, name.replace('.icc', '') + '.icc')
    writeFileSync(path, bytes)
    return { path, profile: cms.readProfile(bytes) }
  }

  function difference(ours: ArrayLike<number>, theirs: ArrayLike<number>) {
    expect(ours.length).toBe(theirs.length)
    let max = 0, sum = 0
    for (let i = 0; i < ours.length; i++) {
      const d = Math.abs(ours[i] - theirs[i])
      max = Math.max(max, d)
      sum += d
    }
    return { max, mean: sum / ours.length }
  }

  const pillow = (input: Uint8ClampedArray, args: Record<string, unknown>) => execFileSync(python, ['-c', PILLOW, JSON.stringify(args)], { input, maxBuffer: 1 << 26 })

  const cases: [string, string, Intent, boolean][] = [
    ['srgb', 'default_cmyk.icc', 'perceptual', false],
    ['srgb', 'default_cmyk.icc', 'relative', false],
    ['srgb', 'default_cmyk.icc', 'relative', true],
    ['srgb', 'default_cmyk.icc', 'saturation', false],
    ['srgb', 'default_cmyk.icc', 'absolute', false],
    ['default_cmyk.icc', 'srgb', 'relative', true],
    ['srgb', 'ps_cmyk.icc', 'perceptual', false],
    ['a98.icc', 'srgb', 'relative', false],
    ['srgb', 'default_gray.icc', 'relative', true],
    ['default_gray.icc', 'default_cmyk.icc', 'perceptual', false],
  ]

  it.each(cases)('%s to %s, %s, BPC %s', (fromName, toName, intent, blackPointCompensation) => {
    const from = load(fromName), to = load(toName)
    const input = noise(PIXELS * from.profile.channels)
    const ours = cms.transform({ from: from.profile, to: to.profile, intent, blackPointCompensation }).apply(input)
    const theirs = pillow(input, {
      from: from.path, to: to.path, inMode: MODE[from.profile.colorSpace], outMode: MODE[to.profile.colorSpace],
      intent: NUMBER[intent], flags: blackPointCompensation ? 0x2000 : 0,
    })
    const d = difference(ours, theirs)
    expect(d.max).toBeLessThanOrEqual(2)
    expect(d.mean).toBeLessThan(0.3)
  })

  it.each([false, true])('soft proof, simulate paper %s', simulatePaper => {
    const image = load('srgb'), printer = load('default_cmyk.icc')
    const input = noise(PIXELS * 3, 5)
    const ours = softProof(cms, { image: image.profile, printer: printer.profile, display: image.profile, simulatePaper }).apply(input)
    const theirs = pillow(input, {
      from: image.path, to: image.path, proof: printer.path, inMode: 'RGB', outMode: 'RGB',
      intent: 1, proofIntent: simulatePaper ? 3 : 1, flags: 0x4000 | 0x2000,
    })
    const d = difference(ours, theirs)
    expect(d.max).toBeLessThanOrEqual(2)
    expect(d.mean).toBeLessThan(0.3)
  })
})
