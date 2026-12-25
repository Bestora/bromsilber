import { describe, expect, it } from 'vitest'
import { adaptationMatrix, BRADFORD, cctToXy, uv1960ToXy, xyToCct, xyToUv1960, xyToXyz } from '../src/color/cat.ts'
import { CONES, fitToCube, xyzToDisplay } from '../src/color/gamut.ts'
import { D50_XYZ, decodeTransfer, encodeTransfer, SPACES } from '../src/color/spaces.ts'
import { apply3, IDENTITY, mul3 } from '../src/math/linalg.ts'
import { balanceIlluminant } from '../src/spectral/tables.ts'
import { chromaticity } from '../src/spectral/upsample.ts'
import { maxDiff } from '../src/testing/index.ts'
import type { Vec3 } from '../src/types/common.ts'
import type { OutputSpace } from '../src/types/image.ts'

const names = Object.keys(SPACES) as OutputSpace[]

describe('colour spaces', () => {
  // Lindbloom's Bradford-adapted D50 matrices, the ones found in ICC profiles.
  const published: [OutputSpace, number[]][] = [
    ['srgb', [0.4360747, 0.3850649, 0.1430804, 0.2225045, 0.7168786, 0.0606169, 0.0139322, 0.0971045, 0.7141733]],
    ['adobe-rgb', [0.6097559, 0.2052401, 0.149224, 0.3111242, 0.625656, 0.0632197, 0.0194811, 0.0608902, 0.7448387]],
    ['prophoto', [0.7976749, 0.1351917, 0.0313534, 0.2880402, 0.7118741, 0.0000857, 0, 0, 0.82521]],
    // The colorants of the Display P3 profile Apple ships, and Rec. 2020 adapted the same way.
    ['display-p3', [0.515102, 0.291965, 0.157153, 0.241182, 0.692236, 0.066582, -0.001050, 0.041882, 0.784378]],
    ['rec2020', [0.673459, 0.165661, 0.125099, 0.279033, 0.675338, 0.045628, -0.001935, 0.029993, 0.797136]],
  ]
  it.each(published)('%s matches the published D50 matrix', (space, matrix) => {
    expect(maxDiff(SPACES[space].toXyzD50, matrix)).toBeLessThan(4e-4)
  })

  it('maps white to the D50 of the ICC and back', () => {
    for (const name of names.filter(n => n !== 'xyz-d50')) {
      expect(maxDiff(apply3(SPACES[name].toXyzD50, [1, 1, 1]), D50_XYZ)).toBeLessThan(1e-9)
      expect(maxDiff(mul3(SPACES[name].fromXyzD50, SPACES[name].toXyzD50), IDENTITY)).toBeLessThan(1e-9)
    }
    expect(maxDiff(SPACES['xyz-d50'].toXyzD50, IDENTITY)).toBeLessThan(1e-12)
  })

  it('has transfer curves that invert each other and are continuous at the toe', () => {
    for (const name of names) {
      const { trc } = SPACES[name]
      for (let v = 0; v <= 1.0001; v += 1 / 512) expect(encodeTransfer(trc, decodeTransfer(trc, v))).toBeCloseTo(v, 9)
      expect(decodeTransfer(trc, 1)).toBeCloseTo(1, 12)
      if (trc.d > 0) expect(decodeTransfer(trc, trc.d + 1e-9) - decodeTransfer(trc, trc.d - 1e-9)).toBeLessThan(2e-5)
    }
    expect(decodeTransfer(SPACES.srgb.trc, 0.5)).toBeCloseTo(0.21404114, 7)
    expect(decodeTransfer(SPACES.prophoto.trc, 1 / 32)).toBeCloseTo(1 / 512, 12)
  })
})

describe('adaptation and colour temperature', () => {
  it('moves one white onto the other and undoes itself', () => {
    const d55 = chromaticity(balanceIlluminant(5500)), a = chromaticity(balanceIlluminant(2856))
    for (const cone of [undefined, BRADFORD]) {
      expect(maxDiff(apply3(adaptationMatrix(a, d55, cone), xyToXyz(a)), xyToXyz(d55))).toBeLessThan(1e-9)
      expect(maxDiff(mul3(adaptationMatrix(d55, a, cone), adaptationMatrix(a, d55, cone)), IDENTITY)).toBeLessThan(1e-9)
    }
    expect(maxDiff(adaptationMatrix(d55, d55), IDENTITY)).toBeLessThan(1e-9)
  })

  it('finds the published temperatures of the CIE illuminants', () => {
    const a = xyToCct([0.44757, 0.40745])
    expect(Math.abs(a.cct - 2856)).toBeLessThan(3)
    expect(Math.abs(a.duv)).toBeLessThan(2e-4)
    const d65 = xyToCct([0.3127, 0.329])
    expect(Math.abs(d65.cct - 6504)).toBeLessThan(5)
    expect(d65.duv).toBeCloseTo(0.0032, 4) // daylight lies on the green side of the Planckian locus
  })

  it('inverts itself on and off the locus', () => {
    for (const [cct, duv] of [[1900, 0], [3200, 0.01], [5500, -0.02], [12000, 0.003], [30000, -0.005]]) {
      const back = xyToCct(cctToXy(cct, duv))
      expect(back.cct / cct).toBeCloseTo(1, 4)
      expect(back.duv).toBeCloseTo(duv, 6)
    }
    expect(maxDiff(uv1960ToXy(xyToUv1960([0.3, 0.4])), [0.3, 0.4])).toBeLessThan(1e-12)
  })
})

describe('gamut and highlights', () => {
  const display = ['srgb', 'display-p3'] as const
  const corners: Vec3[] = [[1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 1, 1], [0, 0, 1], [1, 0, 1]]
  const random = (i: number) => { const x = Math.sin(i * 12.9898) * 43758.5453; return x - Math.floor(x) }
  const colours = (low: number, span: number) => Array.from({ length: 3000 }, (_, i) => [0, 1, 2].map(k => random(3 * i + k) * span + low) as Vec3)

  /** Oklab from linear sRGB with Ottosson's published matrix, not the one derived in gamut.ts. */
  const oklab = (c: Vec3): Vec3 => {
    const [l, m, s] = [
      0.4122214708 * c[0] + 0.5363325363 * c[1] + 0.0514459929 * c[2],
      0.2119034982 * c[0] + 0.6806995451 * c[1] + 0.1073969566 * c[2],
      0.0883024619 * c[0] + 0.2817188376 * c[1] + 0.6299787005 * c[2],
    ].map(Math.cbrt)
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]
  }
  const luminance = (c: Vec3, space: OutputSpace = 'srgb') => apply3(SPACES[space].toXyzD50, c)[1]
  const fitIn = (c: Vec3, space: OutputSpace) => fitToCube(c, luminance(c, space), CONES[space])
  const fit = (c: Vec3) => fitIn(c, 'srgb')
  /** Exposure ramp in steps of 0.01 stop. */
  const ramp = (colour: Vec3, space: OutputSpace, from: number, to: number) =>
    Array.from({ length: Math.round((to - from) * 100) + 1 }, (_, i) => ({ ev: from + i / 100, out: fitIn(colour.map(v => v * 2 ** (from + i / 100)) as Vec3, space) }))

  it('does not touch colours inside the output gamut', () => {
    for (const c of [...corners, ...colours(0, 1)]) for (const space of names) expect(fitIn(c, space)).toEqual(c)
    // Pure yellow once came out with a blue value of 76, pure red as (248, 36, 36).
    for (const space of display) {
      for (const c of corners) expect(maxDiff(xyzToDisplay(apply3(SPACES[space].toXyzD50, c), space), c)).toBeLessThan(1e-9)
    }
  })

  it('puts every colour into 0..1', () => {
    for (const c of colours(-0.3, 1.8)) for (const v of fit(c)) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1) }
  })

  it('keeps luminance and dominant wavelength of a colour outside the gamut that is not too bright', () => {
    /** Direction from grey in linear RGB: constant direction = constant dominant wavelength. */
    const direction = (c: Vec3) => { const v = c.map(x => x - luminance(c)), n = Math.hypot(...v); return v.map(x => x / n) }
    let tested = 0
    for (const c of colours(-0.3, 1.2)) {
      const out = fit(c)
      if (Math.min(...c) >= 0 || luminance(c) <= 0 || Math.max(...out) > 1 - 1e-9) continue
      tested++
      expect(luminance(out)).toBeCloseTo(luminance(c), 9)
      expect(maxDiff(direction(out), direction(c))).toBeLessThan(1e-6)
      expect(Math.min(...out)).toBeLessThan(1e-9)
    }
    expect(tested).toBeGreaterThan(500)
  })

  it('keeps the Oklab hue of a colour that is too bright', () => {
    let worst = 0
    for (const c of colours(0, 2)) {
      const [a, b] = [oklab(c), oklab(fit(c))]
      if (Math.hypot(a[1], a[2]) > 0.05 && Math.hypot(b[1], b[2]) > 0.02) worst = Math.max(worst, Math.abs(Math.atan2(a[1] * b[2] - a[2] * b[1], a[1] * b[1] + a[2] * b[2])))
    }
    expect(worst * 180 / Math.PI).toBeLessThan(0.3) // degrees
  })

  it.each(display)('%s: fades primaries and secondaries to white gradually and at constant hue', space => {
    for (const corner of corners) {
      const steps = ramp(corner, space, -2, 5)
      const toSrgb = (c: Vec3) => apply3(SPACES.srgb.fromXyzD50, apply3(SPACES[space].toXyzD50, c))
      const hue = (c: Vec3) => { const [, a, b] = oklab(toSrgb(c)); return Math.atan2(b, a) * 180 / Math.PI }
      let last = oklab(toSrgb(steps[0].out)), saturation = Infinity
      for (const { ev, out } of steps) {
        const lab = oklab(toSrgb(out))
        expect(Math.hypot(lab[0] - last[0], lab[1] - last[1], lab[2] - last[2])).toBeLessThan(0.005) // per 0.01 stop: no edge
        expect(lab[0]).toBeGreaterThan(last[0] - 1e-3)
        last = lab
        if (ev <= 0) continue
        const now = Math.hypot(lab[1], lab[2]) / lab[0]
        expect(now).toBeLessThanOrEqual(saturation + 1e-9)
        saturation = now
        if (now > 0.02) expect(Math.abs(hue(out) - hue(corner))).toBeLessThan(0.3)
      }
      // Still clearly coloured 1.5 stops beyond the face, white in the end.
      const half = oklab(toSrgb(steps.find(s => s.ev >= 1.5)!.out)), full = oklab(toSrgb(corner))
      expect(Math.hypot(half[1], half[2]) / half[0]).toBeGreaterThan(0.1 * Math.hypot(full[1], full[2]) / full[0])
      expect(maxDiff(steps.at(-1)!.out, [1, 1, 1])).toBeLessThan(1e-9)
    }
  })

  it('takes a pale highlight to white much sooner than a saturated one', () => {
    expect(maxDiff(fit([1.6, 1.44, 1.28]), [1, 1, 1])).toBeLessThan(1e-9)
    expect(Math.min(...fit([1.6, 0.16, 0.16]))).toBeLessThan(0.5)
  })

  it('has no jumps between colours inside, outside and above the cube', () => {
    // Includes the blue corner, next to which Oklab's hue lines leave the sRGB cube.
    const ends: [Vec3, Vec3][] = [[[0.1, 0.1, 1], [-0.1, -0.1, 1]], [[0, 0, 0.8], [0, 0, 1.2]], [[-0.004, 0.3, 0.3], [0.004, 0.3, 0.3]]]
    for (let i = 0; i < 60; i++) ends.push([colours(-0.2, 1.6)[2 * i], colours(-0.2, 1.6)[2 * i + 1]])
    for (const [from, to] of ends) {
      let last = fit(from)
      for (let i = 1; i <= 2000; i++) {
        const out = fit(from.map((v, k) => v + (to[k] - v) * i / 2000) as Vec3)
        expect(maxDiff(out, last)).toBeLessThan(0.02)
        last = out
      }
    }
  })

  it('converts XYZ to display values, neutrals staying neutral', () => {
    for (const name of names.filter(n => n !== 'xyz-d50')) {
      for (const y of [0, 0.001, 0.18, 1, 3]) {
        const out = xyzToDisplay([D50_XYZ[0] * y, y, D50_XYZ[2] * y], name)
        expect(maxDiff(out, [1, 1, 1].map(() => Math.min(1, y)))).toBeLessThan(1e-9)
      }
    }
    expect(maxDiff(xyzToDisplay([0.2, 0.3, 1.4], 'xyz-d50'), [0.2, 0.3, 1])).toBeLessThan(1e-12)
  })
})
