import { Gpu, requestGpu } from '../gpu/gpu.ts'

let shared: Promise<Gpu> | undefined
/** Dawn crashes when the instance is garbage collected while its device is in use. */
const keepAlive: unknown[] = []

/** GPU for tests in Node: Dawn on a software rasteriser. One device per test process. */
export function testGpu(): Promise<Gpu> {
  shared ??= (async () => {
    const { create, globals } = await import('webgpu')
    Object.assign(globalThis, globals)
    const instance = create([])
    keepAlive.push(instance)
    const gpu = await requestGpu(instance as unknown as GPU)
    gpu.device.addEventListener?.('uncapturederror', e => { console.error('WebGPU error:', (e as GPUUncapturedErrorEvent).error.message); process.exitCode = 1 })
    return gpu
  })()
  return shared
}

/** Largest absolute difference between two arrays. */
export function maxDiff(a: ArrayLike<number>, b: ArrayLike<number>): number {
  if (a.length !== b.length) return Infinity
  let m = 0
  for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i]))
  return m
}

export function meanAndVariance(v: ArrayLike<number>, stride = 1, offset = 0): { mean: number; variance: number } {
  let n = 0, mean = 0, m2 = 0
  for (let i = offset; i < v.length; i += stride) { n++; const d = v[i] - mean; mean += d / n; m2 += d * (v[i] - mean) }
  return { mean, variance: m2 / Math.max(1, n - 1) }
}
