import { describe, expect, it } from 'vitest'
import { gammaP } from '../src/math/special.ts'
import { inv3, mul3, nnls } from '../src/math/linalg.ts'
import { hash, pcg, unit } from '../src/math/rng.ts'
import { GRID, integrate, weightsForGpu, sampleForGpu } from '../src/spectral/grid.ts'
import { COMMON, groups8 } from '../src/gpu/wgsl.ts'
import { testGpu } from '../src/testing/index.ts'

describe('base', () => {
  it('gammaP is the Poisson tail for whole n', () => {
    const tail = (n: number, mu: number) => { let s = 0, t = Math.exp(-mu); for (let k = 0; k < n; k++) { s += t; t *= mu / (k + 1) } return 1 - s }
    for (const n of [1, 2, 3, 4, 7]) for (const mu of [0.01, 0.5, 2, 4, 9, 40]) expect(gammaP(n, mu)).toBeCloseTo(tail(n, mu), 10)
  })
  it('linear algebra', () => {
    const m = [2, 1, 0, 0, 3, 1, 1, 0, 1] as const
    const p = mul3([...m], inv3([...m]))
    ;[1, 0, 0, 0, 1, 0, 0, 0, 1].forEach((v, i) => expect(p[i]).toBeCloseTo(v, 12))
    const x = nnls([[1, 0], [0, 1], [1, 1]], [2, -1, 1])
    expect(x[1]).toBe(0); expect(x[0]).toBeCloseTo(1.5, 6)
  })
  it('GPU weights conserve integrals of smooth functions', () => {
    const w = GRID.map(l => Math.exp(-(((l - 550) / 30) ** 2)))
    const f = GRID.map(l => 1 + 0.002 * (l - 550))
    const gpu = weightsForGpu(w), fs = sampleForGpu(f)
    expect(gpu.reduce((s, v, i) => s + v * fs[i], 0)).toBeCloseTo(integrate(w, f), 3)
  })
  it('runs a compute shader and matches the CPU hash', async () => {
    const gpu = await testGpu()
    const out = gpu.field(16, 8, 1)
    const e = gpu.encoder()
    gpu.compute(e, `${COMMON}
      struct P { size: vec2u, seed: u32 }
      @group(0) @binding(0) var<uniform> p: P;
      @group(0) @binding(1) var<storage, read_write> o: array<f32>;
      @compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
        if (any(g.xy >= p.size)) { return; }
        o[g.y * p.size.x + g.x] = unit(hash3(p.seed, g.x, g.y));
      }`, [gpu.uniform([['vec2u', [16, 8]], ['u32', 7]]), out], groups8(16, 8))
    gpu.submit(e)
    const v = await gpu.read(out)
    for (let y = 0; y < 8; y++) for (let x = 0; x < 16; x++) expect(v[y * 16 + x]).toBeCloseTo(unit(hash(7, x, y)), 6)
    expect(pcg(1)).toBeGreaterThan(0)
  })
})
